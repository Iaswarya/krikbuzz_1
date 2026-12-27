import crypto from 'node:crypto';
import type { BallEvent, ExtraType, MatchRecord, MatchScorecard } from '../src/types.js';
import { broadcastBus } from './bus.js';
import {
  buildBallLabel,
  computeMatchScorecard,
  formatOvers,
  getNextDeliveryContext,
  getRunsBucket,
  scorePredictionBucket,
} from './cricket.js';
import {
  getBallsForCycle,
  getInningsSummaries,
  getLeaderboard,
  getMatch,
  insertBall,
  saveInningsSummary,
  scorePendingPredictionsForOver,
  updateBallCommentary,
  updateMatchState,
} from './db.js';
import { generateBallCommentary, generateInningsSummary } from './gemini.js';

export interface SimulateOverride {
  action?: 'ball' | 'wicket' | 'boundary' | 'six' | 'dot' | 'wide' | 'noball' | 'reset';
  runsBat?: number;
  extraType?: ExtraType;
  runsExtra?: number;
  isWicket?: boolean;
  wicketType?: string;
  shotDescription?: string;
}

const SHOT_DESCRIPTIONS: Record<string, string[]> = {
  '0': [
    'solid forward defence',
    'tapped back to the bowler',
    'beaten outside off stump',
    'punched straight to cover',
    'leaves cleanly outside off',
  ],
  '1': [
    'nudged into the gap at mid-wicket',
    'worked past square leg for a single',
    'driven to long-on for one',
    'dropped softly toward point',
    'flicked to fine leg',
  ],
  '2': [
    'pushed through extra cover for a couple',
    'tucked behind square for two',
    'driven wide of long-off, quick two',
    'placed into deep mid-wicket pocket',
  ],
  '3': [
    'threaded past backward point, they sprint three',
    'lobbed over mid-off and saved near the rope',
  ],
  '4': [
    'crisp cover drive racing to the boundary',
    'pulled fiercely in front of square for four',
    'sliced past backward point for a boundary',
    'lofted cleanly over mid-off, one bounce four',
    'swept fine past short fine leg',
  ],
  '6': [
    'launched high over deep mid-wicket',
    'massive slog sweep into the stands',
    'effortless lofted drive straight over the sightscreen',
    'hooked cleanly over fine leg for six',
  ],
  wicket: [
    'edges to the keeper',
    'cleans up middle stump',
    'skies it to deep mid-wicket',
    'trapped plumb in front',
    'smart direct hit at the striker end',
  ],
  wide: ['drifts down the leg side', 'sprayed wide outside off'],
  noball: ['oversteps the front crease', 'high full toss above waist height'],
  bye: ['sneaks past batter and keeper', 'beats the inside edge, they run'],
  legbye: ['deflects off the front pad toward square leg', 'clips the thigh pad'],
};

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught', 'stumped', 'run out'];

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function generateNaturalOutcome(): {
  runsBat: number;
  runsExtra: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: string | null;
  shotDescription: string;
} {
  const r = Math.random();

  if (r < 0.055) {
    // Wide
    return {
      runsBat: 0,
      runsExtra: Math.random() < 0.15 ? 2 : 1,
      extraType: 'wide',
      isWicket: false,
      wicketType: null,
      shotDescription: pickRandom(SHOT_DESCRIPTIONS.wide),
    };
  }
  if (r < 0.08) {
    // No-ball
    const batRuns = Math.random() < 0.35 ? 4 : Math.random() < 0.5 ? 1 : 0;
    return {
      runsBat: batRuns,
      runsExtra: 1,
      extraType: 'noball',
      isWicket: false,
      wicketType: null,
      shotDescription: pickRandom(SHOT_DESCRIPTIONS.noball),
    };
  }
  if (r < 0.105) {
    // Bye / legbye
    const isBye = Math.random() < 0.4;
    return {
      runsBat: 0,
      runsExtra: 1,
      extraType: isBye ? 'bye' : 'legbye',
      isWicket: false,
      wicketType: null,
      shotDescription: pickRandom(SHOT_DESCRIPTIONS[isBye ? 'bye' : 'legbye']),
    };
  }
  if (r < 0.175) {
    // Wicket (~7% per legal ball, keeps T10 lively)
    const wType = pickRandom(WICKET_TYPES);
    return {
      runsBat: 0,
      runsExtra: 0,
      extraType: 'none',
      isWicket: true,
      wicketType: wType,
      shotDescription:
        wType === 'bowled'
          ? 'cleans up middle stump'
          : wType === 'lbw'
            ? 'trapped plumb in front'
            : wType === 'run out'
              ? 'smart direct hit at the striker end'
              : wType === 'stumped'
                ? 'beaten in flight and stumped'
                : 'skies it to deep mid-wicket',
    };
  }
  if (r < 0.39) {
    return {
      runsBat: 0,
      runsExtra: 0,
      extraType: 'none',
      isWicket: false,
      wicketType: null,
      shotDescription: pickRandom(SHOT_DESCRIPTIONS['0']),
    };
  }
  if (r < 0.67) {
    return {
      runsBat: 1,
      runsExtra: 0,
      extraType: 'none',
      isWicket: false,
      wicketType: null,
      shotDescription: pickRandom(SHOT_DESCRIPTIONS['1']),
    };
  }
  if (r < 0.79) {
    return {
      runsBat: 2,
      runsExtra: 0,
      extraType: 'none',
      isWicket: false,
      wicketType: null,
      shotDescription: pickRandom(SHOT_DESCRIPTIONS['2']),
    };
  }
  if (r < 0.81) {
    return {
      runsBat: 3,
      runsExtra: 0,
      extraType: 'none',
      isWicket: false,
      wicketType: null,
      shotDescription: pickRandom(SHOT_DESCRIPTIONS['3']),
    };
  }
  if (r < 0.93) {
    return {
      runsBat: 4,
      runsExtra: 0,
      extraType: 'none',
      isWicket: false,
      wicketType: null,
      shotDescription: pickRandom(SHOT_DESCRIPTIONS['4']),
    };
  }
  return {
    runsBat: 6,
    runsExtra: 0,
    extraType: 'none',
    isWicket: false,
    wicketType: null,
    shotDescription: pickRandom(SHOT_DESCRIPTIONS['6']),
  };
}

function resolveOverrideOutcome(override?: SimulateOverride) {
  if (!override || override.action === 'ball') {
    if (
      override &&
      (override.runsBat !== undefined ||
        override.isWicket !== undefined ||
        override.extraType !== undefined)
    ) {
      const extraType: ExtraType = override.extraType ?? 'none';
      const runsBat = Math.max(0, Math.min(6, Math.floor(override.runsBat ?? 0)));
      const runsExtra =
        override.runsExtra !== undefined
          ? Math.max(0, Math.min(5, Math.floor(override.runsExtra)))
          : extraType === 'wide' || extraType === 'noball'
            ? 1
            : 0;
      const isWicket = Boolean(override.isWicket);
      return {
        runsBat: extraType === 'wide' ? 0 : runsBat,
        runsExtra,
        extraType,
        isWicket,
        wicketType: isWicket ? override.wicketType ?? 'caught' : null,
        shotDescription:
          override.shotDescription ??
          (isWicket
            ? pickRandom(SHOT_DESCRIPTIONS.wicket)
            : pickRandom(SHOT_DESCRIPTIONS[String(runsBat)] ?? SHOT_DESCRIPTIONS['1'])),
      };
    }
    return generateNaturalOutcome();
  }

  switch (override.action) {
    case 'wicket':
      return {
        runsBat: 0,
        runsExtra: 0,
        extraType: 'none' as ExtraType,
        isWicket: true,
        wicketType: override.wicketType ?? 'bowled',
        shotDescription: override.shotDescription ?? 'shatters the timber',
      };
    case 'boundary':
      return {
        runsBat: 4,
        runsExtra: 0,
        extraType: 'none' as ExtraType,
        isWicket: false,
        wicketType: null,
        shotDescription: override.shotDescription ?? pickRandom(SHOT_DESCRIPTIONS['4']),
      };
    case 'six':
      return {
        runsBat: 6,
        runsExtra: 0,
        extraType: 'none' as ExtraType,
        isWicket: false,
        wicketType: null,
        shotDescription: override.shotDescription ?? pickRandom(SHOT_DESCRIPTIONS['6']),
      };
    case 'dot':
      return {
        runsBat: 0,
        runsExtra: 0,
        extraType: 'none' as ExtraType,
        isWicket: false,
        wicketType: null,
        shotDescription: override.shotDescription ?? pickRandom(SHOT_DESCRIPTIONS['0']),
      };
    case 'wide':
      return {
        runsBat: 0,
        runsExtra: 1,
        extraType: 'wide' as ExtraType,
        isWicket: false,
        wicketType: null,
        shotDescription: pickRandom(SHOT_DESCRIPTIONS.wide),
      };
    case 'noball':
      return {
        runsBat: 1,
        runsExtra: 1,
        extraType: 'noball' as ExtraType,
        isWicket: false,
        wicketType: null,
        shotDescription: pickRandom(SHOT_DESCRIPTIONS.noball),
      };
    default:
      return generateNaturalOutcome();
  }
}

function queueCommentary(match: MatchRecord, ball: BallEvent): void {
  // Intentionally fire-and-forget so AI latency never blocks live WebSocket delivery
  void (async () => {
    try {
      const line = await generateBallCommentary({ match, ball });
      updateBallCommentary(match.id, ball.seq, line, 'ready');
      broadcastBus.publish(match.id, {
        type: 'commentary',
        matchId: match.id,
        seq: ball.seq,
        commentary: line,
        commentaryStatus: 'ready',
      });
    } catch (err) {
      console.error('[sim] commentary queue failed:', err);
    }
  })();
}

function queueInningsSummary(
  match: MatchRecord,
  scorecard: MatchScorecard,
  inningsNum: 1 | 2
): void {
  const inn = scorecard.innings.find((i) => i.innings === inningsNum);
  if (!inn) return;

  void (async () => {
    try {
      const result = await generateInningsSummary({ match, innings: inn });
      const summary = {
        id: crypto.randomUUID(),
        matchId: match.id,
        cycle: match.cycle,
        innings: inningsNum,
        headline: result.headline,
        highlights: result.highlights,
        scoreLine: `${inn.battingShort} ${inn.runs}/${inn.wickets} (${inn.overs} ov)`,
        createdAt: new Date().toISOString(),
      };
      saveInningsSummary(summary);
      broadcastBus.publish(match.id, {
        type: 'innings_summary',
        matchId: match.id,
        summary,
      });
    } catch (err) {
      console.error('[sim] innings summary failed:', err);
    }
  })();
}

export function resetMatchCycle(matchId: string): MatchScorecard {
  const match = getMatch(matchId);
  if (!match) throw new Error(`Match ${matchId} not found`);

  const nextCycle = match.cycle + 1;
  updateMatchState(matchId, { cycle: nextCycle, status: 'live' });

  const updated = getMatch(matchId)!;
  const scorecard = computeMatchScorecard(updated, []);
  const summaries = getInningsSummaries(matchId, nextCycle);

  broadcastBus.publish(matchId, {
    type: 'sync',
    matchId,
    latestSeq: updated.latestSeq,
    scorecard,
    summaries,
    viewers: 0, // overwritten by WS hub
  });

  return scorecard;
}

export function simulateDelivery(
  matchId: string,
  override?: SimulateOverride,
  options?: { skipBroadcast?: boolean; skipCommentary?: boolean }
): { ball: BallEvent; scorecard: MatchScorecard; restarted?: boolean } {
  const match = getMatch(matchId);
  if (!match) {
    throw new Error(`Match ${matchId} not found`);
  }

  if (override?.action === 'reset') {
    const scorecard = resetMatchCycle(matchId);
    const freshBalls = getBallsForCycle(matchId, getMatch(matchId)!.cycle);
    if (freshBalls.length > 0) {
      return { ball: freshBalls[freshBalls.length - 1], scorecard, restarted: true };
    }
    // Deliver opening ball immediately after reset
    return simulateDelivery(matchId, { action: 'ball' }, options);
  }

  let cycle = match.cycle;
  let cycleBalls = getBallsForCycle(matchId, cycle);
  let ctx = getNextDeliveryContext(match, cycleBalls);

  if (ctx.matchComplete) {
    // Auto-loop demo match seamlessly while keeping seq strictly monotonically increasing
    cycle += 1;
    updateMatchState(matchId, { cycle, status: 'live' });
    cycleBalls = [];
    const refreshed = getMatch(matchId)!;
    ctx = getNextDeliveryContext(refreshed, cycleBalls);
  }

  const outcome = resolveOverrideOutcome(override);
  const isLegal = outcome.extraType !== 'wide' && outcome.extraType !== 'noball';
  const runsTotal = outcome.runsBat + outcome.runsExtra;
  const nextSeq = match.latestSeq + 1;

  const legalAfter = ctx.state.legalBalls + (isLegal ? 1 : 0);
  const runsAfter = ctx.state.runs + runsTotal;
  const wicketsAfter = ctx.state.wickets + (outcome.isWicket ? 1 : 0);
  const label = buildBallLabel({
    runsBat: outcome.runsBat,
    runsExtra: outcome.runsExtra,
    extraType: outcome.extraType,
    isWicket: outcome.isWicket,
  });

  const ball: BallEvent = {
    seq: nextSeq,
    matchId,
    cycle,
    innings: ctx.innings,
    over: ctx.overNumber,
    ballInOver: ctx.ballInOver,
    legalBall: isLegal,
    isLegal,
    runsBat: outcome.runsBat,
    runsExtra: outcome.runsExtra,
    runsTotal,
    extraType: outcome.extraType,
    isWicket: outcome.isWicket,
    wicketType: outcome.wicketType,
    dismissedBatter: outcome.isWicket ? ctx.state.striker : null,
    batter: ctx.state.striker,
    nonStriker: ctx.state.nonStriker,
    bowler: ctx.state.currentBowler,
    shotDescription: outcome.shotDescription,
    commentary: null,
    commentaryStatus: 'pending',
    label,
    scoreAfter: {
      runs: runsAfter,
      wickets: wicketsAfter,
      overs: formatOvers(legalAfter),
      legalBalls: legalAfter,
    },
    createdAt: new Date().toISOString(),
  };

  insertBall(ball);
  updateMatchState(matchId, { latestSeq: nextSeq, cycle });

  const updatedMatch = getMatch(matchId)!;
  const allCycleBalls = [...cycleBalls, ball];
  const scorecard = computeMatchScorecard(updatedMatch, allCycleBalls);

  // Persist match status transitions
  if (scorecard.status !== updatedMatch.status) {
    updateMatchState(matchId, { status: scorecard.status });
  }

  // Broadcast live ball FIRST (zero AI delay!)
  if (!options?.skipBroadcast) {
    broadcastBus.publish(matchId, {
      type: 'ball',
      matchId,
      seq: ball.seq,
      ball,
      scorecard,
    });
  }

  // Score predictions automatically if this ball completed an over
  const activeInn = scorecard.innings.find((i) => i.innings === ctx.innings);
  const completedOver = activeInn?.overSummaries.find((o) => o.over === ctx.overNumber);
  if (completedOver && completedOver.complete) {
    const actualBucket = getRunsBucket(completedOver.runs);
    const scoredCount = scorePendingPredictionsForOver(
      matchId,
      cycle,
      ctx.innings,
      ctx.overNumber,
      completedOver.runs,
      actualBucket,
      scorePredictionBucket
    );
    if (scoredCount > 0 && !options?.skipBroadcast) {
      broadcastBus.publish(matchId, {
        type: 'leaderboard',
        matchId,
        leaderboard: getLeaderboard(matchId),
        scoredOver: {
          innings: ctx.innings,
          over: ctx.overNumber,
          actualRuns: completedOver.runs,
          actualBucket,
        },
      });
    }
  }

  // Trigger AI innings summary when an innings ends (G2)
  if (activeInn?.isComplete) {
    const existingSummaries = getInningsSummaries(matchId, cycle);
    const alreadyGenerated = existingSummaries.some((s) => s.innings === ctx.innings);
    if (!alreadyGenerated && !options?.skipCommentary) {
      queueInningsSummary(updatedMatch, scorecard, ctx.innings);
    }
  }

  // Queue non-blocking AI commentary
  if (!options?.skipCommentary) {
    queueCommentary(updatedMatch, ball);
  }

  return { ball, scorecard };
}

let demoTimer: NodeJS.Timeout | null = null;
let demoPauseTicks = 0;

export function seedDemoOpeningIfEmpty(): void {
  const demo = getMatch('demo');
  if (demo && demo.latestSeq === 0) {
    // Seed 7 crisp opening deliveries so the live scoreboard feels alive immediately
    const openingActions: SimulateOverride[] = [
      { action: 'ball', runsBat: 1 },
      { action: 'boundary' },
      { action: 'dot' },
      { action: 'ball', runsBat: 2 },
      { action: 'six' },
      { action: 'dot' },
      { action: 'wicket', wicketType: 'caught' },
    ];
    for (const act of openingActions) {
      simulateDelivery('demo', act, { skipBroadcast: true, skipCommentary: true });
    }
    // Backfill quick instant commentary for seeded balls in background
    const seeded = getBallsForCycle('demo', 1);
    const matchNow = getMatch('demo')!;
    for (const b of seeded) {
      queueCommentary(matchNow, b);
    }
  }

  const classic = getMatch('che-hyd');
  if (classic && classic.latestSeq === 0) {
    const seedClassic: SimulateOverride[] = [
      { action: 'boundary' },
      { action: 'ball', runsBat: 1 },
      { action: 'dot' },
      { action: 'six' },
    ];
    for (const act of seedClassic) {
      simulateDelivery('che-hyd', act, { skipBroadcast: true, skipCommentary: true });
    }
    const seeded = getBallsForCycle('che-hyd', 1);
    const matchNow = getMatch('che-hyd')!;
    for (const b of seeded) {
      queueCommentary(matchNow, b);
    }
  }
}

export function startDemoSimulator(intervalMs = 2800): void {
  if (demoTimer) return;
  seedDemoOpeningIfEmpty();

  demoTimer = setInterval(() => {
    try {
      const match = getMatch('demo');
      if (!match) return;

      if (demoPauseTicks > 0) {
        demoPauseTicks -= 1;
        return;
      }

      const cycleBalls = getBallsForCycle('demo', match.cycle);
      const scorecard = computeMatchScorecard(match, cycleBalls);

      if (scorecard.status === 'completed') {
        // Brief pause (~5.6s) after match result before starting next live loop
        demoPauseTicks = 1;
        resetMatchCycle('demo');
        return;
      }

      simulateDelivery('demo');
    } catch (err) {
      console.error('[sim] demo tick error:', err);
    }
  }, intervalMs);

  console.log(`[sim] Live demo match simulator active (${intervalMs}ms per ball)`);
}

export function stopDemoSimulator(): void {
  if (demoTimer) {
    clearInterval(demoTimer);
    demoTimer = null;
  }
}
