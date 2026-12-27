import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  type AuthenticatedRequest,
  hashPassword,
  requireAdmin,
  requireAuth,
  signToken,
  verifyPassword,
  verifyTimingSafeString,
} from './server/auth.js';
import { broadcastBus } from './server/bus.js';
import { buildMatchFactSheet, computeMatchScorecard } from './server/cricket.js';
import {
  createPrediction,
  createUser,
  findUserByEmail,
  getBallsForCycle,
  getBallsSince,
  getChatMessages,
  getInningsSummaries,
  getLeaderboard,
  getMatch,
  getUserPredictions,
  hasAnyAdmin,
  insertChatMessage,
  listMatches,
  seedInitialMatches,
} from './server/db.js';
import { getAdminPasscode, getPort, isProduction } from './server/env.js';
import { answerMatchQuestion, moderateChatMessage } from './server/gemini.js';
import { simulateDelivery, startDemoSimulator, stopDemoSimulator } from './server/simulator.js';
import { attachWebSocketHub, getMatchViewerCount } from './server/ws.js';
import type { MatchSummaryItem, PredictionBucket } from './src/types.js';

const PORT = getPort(3000);
const isProd = isProduction();

// Seed database matches on startup
seedInitialMatches();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));

// Same-origin friendly security headers (no X-Frame-Options to preserve iframe preview)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Rate limiter for fan chat: max 5 messages per 10 seconds per user
const chatRateMap = new Map<string, number[]>();
const CHAT_LIMIT_COUNT = 5;
const CHAT_WINDOW_MS = 10_000;

function checkChatRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const prev = chatRateMap.get(userId) ?? [];
  const active = prev.filter((ts) => now - ts < CHAT_WINDOW_MS);
  if (active.length >= CHAT_LIMIT_COUNT) {
    const oldest = active[0];
    const retryAfterSec = Math.max(1, Math.ceil((CHAT_WINDOW_MS - (now - oldest)) / 1000));
    chatRateMap.set(userId, active);
    return { allowed: false, retryAfterSec };
  }
  active.push(now);
  chatRateMap.set(userId, active);
  return { allowed: true, retryAfterSec: 0 };
}

// ---------- Validation schemas ----------
const signupSchema = z.object({
  email: z.string().email().max(180),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
});

const loginSchema = z.object({
  email: z.string().email().max(180),
  password: z.string().min(1).max(128),
});

const claimAdminSchema = z.object({
  email: z.string().email().max(180),
  password: z.string().min(8, 'Admin password must be at least 8 characters').max(128),
  name: z.string().trim().min(2).max(60),
  passcode: z.string().max(128).optional(),
});

const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2), z.coerce.number().int().min(1).max(2)]),
  over: z.coerce.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(320, 'Message max 320 characters'),
});

const askSchema = z.object({
  question: z.string().trim().min(2, 'Enter a question about the match').max(300),
});

const simulateSchema = z
  .object({
    action: z
      .enum(['ball', 'wicket', 'boundary', 'six', 'dot', 'wide', 'noball', 'reset'])
      .optional(),
    runsBat: z.number().int().min(0).max(6).optional(),
    runsExtra: z.number().int().min(0).max(5).optional(),
    extraType: z.enum(['none', 'wide', 'noball', 'bye', 'legbye']).optional(),
    isWicket: z.boolean().optional(),
    wicketType: z.string().max(40).optional(),
    shotDescription: z.string().max(120).optional(),
  })
  .optional();

// ---------- Health ----------
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

// ---------- Auth & Roles ----------
app.get('/api/auth/status', (_req: Request, res: Response) => {
  const adminEnvConfigured = getAdminPasscode().length > 0;
  res.json({
    adminConfigured: adminEnvConfigured || hasAnyAdmin(),
    requiresEnvPasscode: adminEnvConfigured,
  });
});

app.post('/api/auth/signup', (req: Request, res: Response) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid signup data.' });
    return;
  }

  const email = parsed.data.email.toLowerCase().trim();
  if (findUserByEmail(email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const user = createUser({
    id: crypto.randomUUID(),
    email,
    name: parsed.data.name,
    passwordHash: hashPassword(parsed.data.password),
    role: 'fan', // Always enforce fan role server-side on signup
  });

  const token = signToken(user);
  res.status(201).json({ token, user });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid credentials.' });
    return;
  }

  const email = parsed.data.email.toLowerCase().trim();
  const record = findUserByEmail(email);
  if (!record || !verifyPassword(parsed.data.password, record.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const user = {
    id: record.id,
    email: record.email,
    name: record.name,
    role: record.role,
    createdAt: record.createdAt,
  };
  const token = signToken(user);
  res.json({ token, user });
});

app.post('/api/auth/claim-admin', (req: Request, res: Response) => {
  const parsed = claimAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid admin setup data.' });
    return;
  }

  const envPasscode = getAdminPasscode();
  if (envPasscode.length > 0) {
    if (!parsed.data.passcode || !verifyTimingSafeString(parsed.data.passcode, envPasscode)) {
      res.status(403).json({ error: 'Valid admin passcode required.' });
      return;
    }
  } else if (hasAnyAdmin()) {
    res.status(403).json({
      error: 'An admin account is already registered. Sign in with your admin email and password.',
    });
    return;
  }

  const email = parsed.data.email.toLowerCase().trim();
  if (findUserByEmail(email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const user = createUser({
    id: crypto.randomUUID(),
    email,
    name: parsed.data.name,
    passwordHash: hashPassword(parsed.data.password),
    role: 'admin',
  });

  const token = signToken(user);
  res.status(201).json({ token, user });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

// ---------- Matches & Live Feed ----------
app.get('/api/matches', (_req: Request, res: Response) => {
  const all = listMatches();
  const summaries: MatchSummaryItem[] = all.map((m) => {
    const cycleBalls = getBallsForCycle(m.id, m.cycle);
    const sc = computeMatchScorecard(m, cycleBalls);
    const activeInn =
      sc.currentInnings === 2 && sc.innings[1] ? sc.innings[1] : sc.innings[0];

    return {
      id: m.id,
      title: m.title,
      shortTitle: m.shortTitle,
      venue: m.venue,
      format: m.format,
      oversLimit: m.oversLimit,
      status: sc.status,
      isDemo: m.isDemo,
      cycle: m.cycle,
      latestSeq: m.latestSeq,
      tossSummary: m.tossSummary,
      teamA: {
        name: m.teamA.name,
        shortName: m.teamA.shortName,
        color: m.teamA.color,
      },
      teamB: {
        name: m.teamB.name,
        shortName: m.teamB.shortName,
        color: m.teamB.color,
      },
      headlineScore: {
        battingShort: activeInn.battingShort,
        runs: activeInn.runs,
        wickets: activeInn.wickets,
        overs: activeInn.overs,
        runRate: activeInn.runRate,
        target: sc.target,
        resultText: sc.resultText,
      },
    };
  });

  res.json({ matches: summaries });
});

app.get('/api/matches/:id', (req: Request, res: Response) => {
  const match = getMatch(String(req.params.id));
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }

  const cycleBalls = getBallsForCycle(match.id, match.cycle);
  const scorecard = computeMatchScorecard(match, cycleBalls);
  const summaries = getInningsSummaries(match.id, match.cycle);

  res.json({
    match: {
      id: match.id,
      title: match.title,
      shortTitle: match.shortTitle,
      venue: match.venue,
      format: match.format,
      oversLimit: match.oversLimit,
      status: scorecard.status,
      cycle: match.cycle,
      tossSummary: match.tossSummary,
      teamA: match.teamA,
      teamB: match.teamB,
      isDemo: match.isDemo,
      latestSeq: match.latestSeq,
    },
    scorecard,
    summaries,
    recentBalls: cycleBalls.slice(-60),
    viewers: getMatchViewerCount(match.id),
  });
});

app.get('/api/matches/:id/balls', (req: Request, res: Response) => {
  const matchId = String(req.params.id);
  const match = getMatch(matchId);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }

  const sinceRaw = req.query.since;
  const since =
    sinceRaw !== undefined && String(sinceRaw).trim() !== '' && Number.isFinite(Number(sinceRaw))
      ? Math.max(0, Math.floor(Number(sinceRaw)))
      : 0;

  const balls = getBallsSince(matchId, since, 1000);
  res.json({ balls, latestSeq: match.latestSeq });
});

// ---------- Predictions & Leaderboard ----------
app.get(
  '/api/matches/:id/predictions/me',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const match = getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const predictions = getUserPredictions(match.id, req.user!.id, match.cycle);
    res.json({ predictions });
  }
);

app.post(
  '/api/matches/:id/predictions',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const match = getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Provide innings (1 or 2), over, and bucket (0-5, 6-10, 11+).',
      });
      return;
    }

    const innings = parsed.data.innings as 1 | 2;
    const over = parsed.data.over;
    const bucket = parsed.data.bucket as PredictionBucket;

    if (over > match.oversLimit) {
      res.status(400).json({ error: `Over must be between 1 and ${match.oversLimit}.` });
      return;
    }

    const cycleBalls = getBallsForCycle(match.id, match.cycle);
    const scorecard = computeMatchScorecard(match, cycleBalls);

    if (scorecard.status === 'completed') {
      res.status(409).json({ error: 'This match has ended. Predictions are locked.' });
      return;
    }

    if (innings < scorecard.currentInnings) {
      res.status(409).json({ error: `Innings ${innings} has already concluded.` });
      return;
    }

    const overKey = `${innings}:${over}`;
    if (scorecard.startedOvers[overKey] || scorecard.completedOvers[overKey]) {
      res.status(409).json({
        error: `Over ${over} of innings ${innings} has already started. Predictions are locked.`,
      });
      return;
    }

    try {
      const prediction = createPrediction({
        id: crypto.randomUUID(),
        matchId: match.id,
        cycle: match.cycle,
        userId: req.user!.id,
        innings,
        over,
        bucket,
      });

      broadcastBus.publish(match.id, {
        type: 'leaderboard',
        matchId: match.id,
        leaderboard: getLeaderboard(match.id),
      });

      res.status(201).json({ prediction });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE constraint')) {
        res.status(409).json({
          error: `You already submitted a prediction for Innings ${innings}, Over ${over}.`,
        });
        return;
      }
      throw err;
    }
  }
);

app.get('/api/matches/:id/leaderboard', (req: Request, res: Response) => {
  const match = getMatch(String(req.params.id));
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  res.json({ leaderboard: getLeaderboard(match.id) });
});

// ---------- Fan Chat (rate limited + AI moderated) ----------
app.get('/api/matches/:id/chat', (req: Request, res: Response) => {
  const match = getMatch(String(req.params.id));
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  res.json({ messages: getChatMessages(match.id, 80) });
});

app.post(
  '/api/matches/:id/chat',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const match = getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid chat message.' });
      return;
    }

    // Check rate limit first (5 messages per 10 seconds)
    const rate = checkChatRateLimit(req.user!.id);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: `Slow down — limit is 5 messages per 10 seconds. Try again in ${rate.retryAfterSec}s.`,
      });
      return;
    }

    // AI moderation (blocks abuse with HTTP 422)
    const moderation = await moderateChatMessage(parsed.data.text);
    if (!moderation.allowed) {
      res.status(422).json({
        error: moderation.reason || 'Message blocked by moderation.',
        moderated: true,
      });
      return;
    }

    const message = {
      id: crypto.randomUUID(),
      matchId: match.id,
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
      text: parsed.data.text,
      createdAt: new Date().toISOString(),
    };

    insertChatMessage(message);
    broadcastBus.publish(match.id, {
      type: 'chat',
      matchId: match.id,
      message,
    });

    res.status(201).json({ message });
  }
);

// ---------- Ask the Match (Grounded AI Q&A) ----------
app.post('/api/matches/:id/ask', async (req: Request, res: Response) => {
  const match = getMatch(String(req.params.id));
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }

  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Enter a valid question.' });
    return;
  }

  try {
    const cycleBalls = getBallsForCycle(match.id, match.cycle);
    const scorecard = computeMatchScorecard(match, cycleBalls);
    const factSheet = buildMatchFactSheet(match, scorecard, cycleBalls);
    const activeInn =
      scorecard.currentInnings === 2 && scorecard.innings[1]
        ? scorecard.innings[1]
        : scorecard.innings[0];

    const result = await answerMatchQuestion({
      question: parsed.data.question,
      factSheet,
    });

    res.json({
      answer: result.answer,
      refused: result.refused,
      generatedAt: new Date().toISOString(),
      dataPoints: {
        score: `${activeInn.battingShort} ${activeInn.runs}/${activeInn.wickets}`,
        overs: activeInn.overs,
        latestSeq: scorecard.latestSeq,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to answer right now. Please try again.';
    res.status(502).json({ error: message });
  }
});

// ---------- Admin Simulate ----------
app.post(
  '/api/matches/:id/simulate',
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    const matchId = String(req.params.id);
    const match = getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const parsed = simulateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid simulation payload.' });
      return;
    }

    const result = simulateDelivery(matchId, parsed.data);
    res.status(201).json({
      ball: result.ball,
      scorecard: result.scorecard,
    });
  }
);

// ---------- Error handler for API routes ----------
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use((err: Error, _req: Request, res: Response, _next: express.NextFunction) => {
  console.error('[server] unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error.' });
});

// ---------- HTTP + WebSocket + Frontend Boot ----------
const httpServer = http.createServer(app);
attachWebSocketHub(httpServer);

async function bootstrap() {
  // Initialize optional Redis Pub/Sub without blocking or aborting startup
  void broadcastBus.init();

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  startDemoSimulator(2800);

  httpServer.listen(PORT, '0.0.0.0', () => {
    const busStatus = broadcastBus.getStatus();
    console.log(
      `[server] Krikbuzz Live running at http://localhost:${PORT} (broadcast: ${busStatus.mode})`
    );
  });
}

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] Received ${signal}, shutting down cleanly...`);
  stopDemoSimulator();
  void broadcastBus.close().finally(() => {
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

bootstrap().catch((err) => {
  console.error('[server] fatal startup error:', err);
  process.exit(1);
});
