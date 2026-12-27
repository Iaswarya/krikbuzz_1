import { GoogleGenAI } from '@google/genai';
import type { BallEvent, InningsScorecard, MatchRecord } from '../src/types.js';
import { getGeminiApiKey } from './env.js';

const geminiApiKey = getGeminiApiKey();
const hasGeminiKey = geminiApiKey.length > 0;

const ai = hasGeminiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 4500,
      },
    })
  : null;

const MODEL = 'gemini-helium';

// Circuit breaker so a free-tier 429 quota error or repeated upstream timeout fails fast
let quotaCooldownUntil = 0;
let lastQuotaErrorMessage = '';

// Rate guard for background demo commentary so looping demo balls never starve user Q&A / moderation
let lastCommentaryCallAt = 0;
const AUTO_COMMENTARY_MIN_GAP_MS = 12_000;

function isGeminiCoolingDown(): boolean {
  return Date.now() < quotaCooldownUntil;
}

function handleGeminiError(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('rate limit')
  ) {
    lastQuotaErrorMessage = msg;
    quotaCooldownUntil = Date.now() + 5 * 60 * 1000; // 5-minute cooldown
  } else if (msg.toLowerCase().includes('timed out')) {
    quotaCooldownUntil = Date.now() + 45 * 1000; // 45s cooldown after upstream timeout
  }
}

async function withFastTimeout<T>(promise: Promise<T>, ms = 6500): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('AI request timed out')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Fast deterministic pre-filter so obvious abuse is always blocked immediately with HTTP 422
const BLOCKED_TERMS = [
  /\b(fuck|fucking|fucker|shit|bullshit|bitch|asshole|bastard|dickhead|cunt|motherfucker|slut|whore|retard|nigger|faggot|kys|kill\s+yourself|die\s+bitch|rape|idiot\s+moron)\b/i,
  /\b(mc|bc|bhenchod|madarchod|chutiya|gaandu|harami|randi|kamina)\b/i,
];

function checkDeterministicAbuse(text: string): { allowed: boolean; reason?: string } {
  const normalized = text.replace(/[@$!*_.-]/g, '').toLowerCase();
  for (const re of BLOCKED_TERMS) {
    if (re.test(text) || re.test(normalized)) {
      return {
        allowed: false,
        reason: 'Contains abusive or offensive language prohibited in match chat.',
      };
    }
  }
  return { allowed: true };
}

function formatDeterministicCommentary(ball: BallEvent): string {
  const ovStr = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    return `OUT! ${ball.dismissedBatter ?? ball.batter} departs (${ball.wicketType ?? 'caught'}) off ${ball.bowler} at ${ovStr}. Score ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}.`;
  }
  if (ball.runsBat === 6) {
    return `SIX! ${ball.batter} clears the ropes off ${ball.bowler} (${ball.shotDescription}). Score ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}.`;
  }
  if (ball.runsBat === 4) {
    return `FOUR! ${ball.batter} finds the fence off ${ball.bowler} (${ball.shotDescription}). Score ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}.`;
  }
  if (ball.extraType === 'wide') {
    return `Wide ball from ${ball.bowler}, ${ball.runsExtra} extra added. Score ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}.`;
  }
  if (ball.extraType === 'noball') {
    return `No-ball by ${ball.bowler}! ${ball.runsTotal} runs added to the total.`;
  }
  if (ball.runsTotal === 0) {
    return `Dot ball from ${ball.bowler} to ${ball.batter} (${ball.shotDescription}).`;
  }
  return `${ball.runsTotal} run${ball.runsTotal === 1 ? '' : 's'} — ${ball.batter} off ${ball.bowler} (${ball.shotDescription}).`;
}

export async function generateBallCommentary(params: {
  match: MatchRecord;
  ball: BallEvent;
}): Promise<string> {
  const { match, ball } = params;
  const fallback = formatDeterministicCommentary(ball);

  if (!ai || isGeminiCoolingDown()) {
    return fallback;
  }

  // Prioritize key match moments (wickets, boundaries) and pace auto-commentary
  const isKeyEvent = ball.isWicket || ball.runsBat >= 4;
  const now = Date.now();
  if (!isKeyEvent && now - lastCommentaryCallAt < AUTO_COMMENTARY_MIN_GAP_MS) {
    return fallback;
  }
  lastCommentaryCallAt = now;

  try {
    const factPayload = {
      match: match.shortTitle,
      innings: ball.innings,
      overBall: `${ball.over - 1}.${ball.ballInOver}`,
      batter: ball.batter,
      bowler: ball.bowler,
      label: ball.label,
      runsBat: ball.runsBat,
      runsExtra: ball.runsExtra,
      runsTotal: ball.runsTotal,
      extraType: ball.extraType,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      dismissedBatter: ball.dismissedBatter,
      shotDescription: ball.shotDescription,
      scoreAfter: ball.scoreAfter,
    };

    const interaction = await withFastTimeout(
      ai.interactions.create({
        model: MODEL,
        system_instruction:
          'You are a crisp Indian cricket broadcast commentator. Write EXACTLY ONE lively sentence of commentary (max 22 words) using ONLY the JSON ball facts provided. Never invent players, speeds, crowd reactions, or statistics not in the JSON.',
        input: JSON.stringify(factPayload),
        generation_config: {
          thinking_level: 'minimal',
        },
        store: false,
      })
    );

    const text = interaction.output_text?.trim().replace(/\s+/g, ' ');
    return text && text.length > 0 ? text : fallback;
  } catch (err) {
    handleGeminiError(err);
    console.warn('[gemini] commentary fallback:', err instanceof Error ? err.message : err);
    return fallback;
  }
}

export async function moderateChatMessage(
  text: string
): Promise<{ allowed: boolean; reason?: string }> {
  const preCheck = checkDeterministicAbuse(text);
  if (!preCheck.allowed) {
    return preCheck;
  }

  if (!ai || isGeminiCoolingDown()) {
    return { allowed: true };
  }

  try {
    const interaction = await withFastTimeout(
      ai.interactions.create({
        model: MODEL,
        system_instruction:
          'You moderate a live cricket fan chat. Block hate speech, slurs, harassment, threats, explicit profanity, sexual abuse, or spam/scam links. Allow lively friendly sports banter, cheering, cricket criticism ("bad shot", "terrible over"), and emojis.',
        input: `Moderate this fan chat message: ${JSON.stringify(text)}`,
        generation_config: {
          thinking_level: 'minimal',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              allowed: { type: 'boolean', description: 'True if safe for fan chat.' },
              reason: {
                type: 'string',
                description: 'Short plain-English reason if blocked, else empty string.',
              },
            },
            required: ['allowed', 'reason'],
          },
        },
        store: false,
      })
    );

    const raw = interaction.output_text?.trim();
    if (!raw) return { allowed: true };
    const parsed = JSON.parse(raw) as { allowed?: boolean; reason?: string };
    if (parsed.allowed === false) {
      return {
        allowed: false,
        reason: parsed.reason || 'Message flagged as abusive or disrespectful.',
      };
    }
    return { allowed: true };
  } catch (err) {
    handleGeminiError(err);
    console.warn('[gemini] moderation check error:', err instanceof Error ? err.message : err);
    return { allowed: true };
  }
}

export async function answerMatchQuestion(params: {
  question: string;
  factSheet: Record<string, unknown>;
}): Promise<{ answer: string; refused: boolean }> {
  const { question, factSheet } = params;

  if (!ai) {
    throw new Error(
      'AI Q&A service is not configured. Ensure GEMINI_API_KEY is set in Settings > Secrets.'
    );
  }

  if (isGeminiCoolingDown()) {
    throw new Error(
      lastQuotaErrorMessage ||
        'Gemini API quota is temporarily exhausted. Check your API key tier in Settings > Secrets or retry shortly.'
    );
  }

  try {
    const interaction = await withFastTimeout(
      ai.interactions.create({
        model: MODEL,
        system_instruction: [
          'You are "Ask the Match", a strictly grounded cricket statistics assistant for Krikbuzz Live.',
          'RULES (non-negotiable):',
          '1. Answer ONLY using facts explicitly present in the provided MATCH_DATA JSON.',
          '2. NEVER invent, estimate, or extrapolate any number, stat, career record, weather, umpire name, attendance, pitch report, or future outcome.',
          '3. If the question cannot be answered strictly from MATCH_DATA (for example: who will win, career stats, weather, umpire, player age, coach, or past seasons), set refused=true and politely state that the live match data does not include that information.',
          '4. When answering, be concise (1–3 sentences) and quote exact numbers from MATCH_DATA (runs, balls, strike rate, overs, wickets, economy, sequence number if helpful).',
        ].join('\n'),
        input: `MATCH_DATA:\n${JSON.stringify(factSheet)}\n\nQUESTION: ${question}`,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              answer: { type: 'string', description: 'Concise grounded answer or polite refusal.' },
              refused: {
                type: 'boolean',
                description: 'True if the match data cannot answer the question.',
              },
            },
            required: ['answer', 'refused'],
          },
        },
        store: false,
      }),
      8000
    );

    const raw = interaction.output_text?.trim();
    if (!raw) {
      throw new Error('AI returned an empty response.');
    }

    const parsed = JSON.parse(raw) as { answer?: string; refused?: boolean };
    return {
      answer: parsed.answer?.trim() || 'I cannot answer that from the current match data.',
      refused: Boolean(parsed.refused),
    };
  } catch (err) {
    handleGeminiError(err);
    throw err;
  }
}

export async function generateInningsSummary(params: {
  match: MatchRecord;
  innings: InningsScorecard;
}): Promise<{ headline: string; highlights: string[] }> {
  const { match, innings } = params;
  const topBatters = [...innings.batters]
    .sort((a, b) => b.runs - a.runs)
    .slice(0, 3)
    .map((b) => ({
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.strikeRate,
    }));
  const topBowlers = [...innings.bowlers]
    .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
    .slice(0, 3)
    .map((b) => ({
      name: b.name,
      wickets: b.wickets,
      runs: b.runs,
      overs: b.overs,
      economy: b.economy,
    }));

  const fallback = {
    headline: `${innings.battingTeam} finish on ${innings.runs}/${innings.wickets} (${innings.overs} ov)`,
    highlights: [
      topBatters[0]
        ? `${topBatters[0].name} led the batting with ${topBatters[0].runs} off ${topBatters[0].balls} balls (SR ${topBatters[0].strikeRate}).`
        : `${innings.battingTeam} scored ${innings.runs} runs at ${innings.runRate.toFixed(2)} per over.`,
      topBowlers[0] && topBowlers[0].wickets > 0
        ? `${topBowlers[0].name} led the attack with ${topBowlers[0].wickets}/${topBowlers[0].runs} in ${topBowlers[0].overs} overs.`
        : `Extras contributed ${innings.extras.total} runs to the innings total.`,
      `Run rate finished at ${innings.runRate.toFixed(2)} with ${innings.fallOfWickets.length} wicket${innings.fallOfWickets.length === 1 ? '' : 's'} falling.`,
    ],
  };

  if (!ai || isGeminiCoolingDown()) return fallback;

  try {
    const data = {
      matchTitle: match.title,
      inningsNumber: innings.innings,
      battingTeam: innings.battingTeam,
      bowlingTeam: innings.bowlingTeam,
      runs: innings.runs,
      wickets: innings.wickets,
      overs: innings.overs,
      runRate: innings.runRate,
      extras: innings.extras,
      topBatters,
      topBowlers,
      fallOfWickets: innings.fallOfWickets,
      overTotals: innings.overSummaries.map((o) => ({
        over: o.over,
        runs: o.runs,
        wickets: o.wickets,
      })),
    };

    const interaction = await withFastTimeout(
      ai.interactions.create({
        model: MODEL,
        system_instruction:
          'You summarize a completed cricket innings. Return a sharp headline and EXACTLY 3 crisp bullet highlights using ONLY the numbers and names present in the JSON data. Never invent any fact.',
        input: JSON.stringify(data),
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              headline: { type: 'string' },
              highlights: {
                type: 'array',
                items: { type: 'string' },
                minItems: 3,
                maxItems: 3,
              },
            },
            required: ['headline', 'highlights'],
          },
        },
        store: false,
      })
    );

    const raw = interaction.output_text?.trim();
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { headline?: string; highlights?: string[] };
    if (
      parsed.headline &&
      Array.isArray(parsed.highlights) &&
      parsed.highlights.length === 3
    ) {
      return {
        headline: parsed.headline.trim(),
        highlights: parsed.highlights.map((h) => h.trim()),
      };
    }
    return fallback;
  } catch (err) {
    handleGeminiError(err);
    console.warn('[gemini] innings summary fallback:', err instanceof Error ? err.message : err);
    return fallback;
  }
}
