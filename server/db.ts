import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  BallEvent,
  ChatMessage,
  ExtraType,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  PredictionBucket,
  PredictionRecord,
  TeamConfig,
  User,
  UserRole,
} from '../src/types.js';

import { getDatabaseUrl } from './env.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function resolveSqlitePath(): string {
  const dbUrl = getDatabaseUrl();
  if (dbUrl) {
    if (dbUrl.startsWith('file:')) {
      const stripped = dbUrl.slice(5);
      return path.resolve(stripped || path.join(DATA_DIR, 'krikbuzz.db'));
    }
    if (dbUrl.startsWith('sqlite:')) {
      const stripped = dbUrl.slice(7).replace(/^\/\//, '');
      return path.resolve(stripped || path.join(DATA_DIR, 'krikbuzz.db'));
    }
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(dbUrl)) {
      console.warn(
        '[db] Non-SQLite DATABASE_URL detected; continuing with local SQLite storage at ./data/krikbuzz.db.'
      );
      return path.join(DATA_DIR, 'krikbuzz.db');
    }
    return path.resolve(dbUrl);
  }
  return path.join(DATA_DIR, 'krikbuzz.db');
}

const DB_PATH = resolveSqlitePath();
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('fan', 'admin')) DEFAULT 'fan',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    short_title TEXT NOT NULL,
    venue TEXT NOT NULL,
    format TEXT NOT NULL,
    overs_limit INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('live', 'innings_break', 'completed')) DEFAULT 'live',
    cycle INTEGER NOT NULL DEFAULT 1,
    team_a_json TEXT NOT NULL,
    team_b_json TEXT NOT NULL,
    toss_summary TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0,
    latest_seq INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS balls (
    match_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    cycle INTEGER NOT NULL,
    innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
    over_num INTEGER NOT NULL,
    ball_in_over INTEGER NOT NULL,
    is_legal INTEGER NOT NULL,
    runs_bat INTEGER NOT NULL,
    runs_extra INTEGER NOT NULL,
    runs_total INTEGER NOT NULL,
    extra_type TEXT NOT NULL,
    is_wicket INTEGER NOT NULL,
    wicket_type TEXT,
    dismissed_batter TEXT,
    batter TEXT NOT NULL,
    non_striker TEXT NOT NULL,
    bowler TEXT NOT NULL,
    shot_description TEXT NOT NULL,
    commentary TEXT,
    commentary_status TEXT NOT NULL DEFAULT 'pending',
    label TEXT NOT NULL,
    score_runs_after INTEGER NOT NULL,
    score_wickets_after INTEGER NOT NULL,
    score_overs_after TEXT NOT NULL,
    score_legal_balls_after INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (match_id, seq),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_seq
    ON balls(match_id, cycle, seq);

  CREATE TABLE IF NOT EXISTS predictions (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    cycle INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
    over_num INTEGER NOT NULL,
    bucket TEXT NOT NULL CHECK(bucket IN ('0-5', '6-10', '11+')),
    status TEXT NOT NULL CHECK(status IN ('pending', 'scored')) DEFAULT 'pending',
    actual_runs INTEGER,
    actual_bucket TEXT,
    points_awarded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE(match_id, cycle, user_id, innings, over_num),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    user_role TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_chat_match_time
    ON chat_messages(match_id, created_at);

  CREATE TABLE IF NOT EXISTS ws_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instance_id TEXT NOT NULL,
    match_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS innings_summaries (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    cycle INTEGER NOT NULL,
    innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
    headline TEXT NOT NULL,
    highlights_json TEXT NOT NULL,
    score_line TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(match_id, cycle, innings),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
  );
`);

export const TEAM_MUMBAI: TeamConfig = {
  name: 'Mumbai Mavericks',
  shortName: 'MUM',
  color: '#0B5FA5',
  battingOrder: [
    'Rohan Kulkarni',
    'Ishaan Deshmukh',
    'Surya Nair',
    'Tilak Verma',
    'Hardik Rathore',
    'Nehal Joshi',
    'Krunal Shetty',
    'Deepak Chahar',
    'Jasprit Bedi',
    'Arjun Malik',
    'Ravi Bishnoi',
  ],
  bowlers: [
    'Jasprit Bedi',
    'Deepak Chahar',
    'Hardik Rathore',
    'Ravi Bishnoi',
    'Krunal Shetty',
  ],
};

export const TEAM_BENGALURU: TeamConfig = {
  name: 'Bengaluru Strikers',
  shortName: 'BLR',
  color: '#C81E1E',
  battingOrder: [
    'Virat Menon',
    'Faf Carter',
    'Rajat Patidar',
    'Glenn Miller',
    'Dinesh Karthik',
    'Mahipal Lomror',
    'Wanindu Silva',
    'Mohammed Siraj',
    'Akash Deep',
    'Yash Dayal',
    'Karn Sharma',
  ],
  bowlers: [
    'Mohammed Siraj',
    'Yash Dayal',
    'Akash Deep',
    'Wanindu Silva',
    'Karn Sharma',
  ],
};

export const TEAM_CHENNAI: TeamConfig = {
  name: 'Chennai Super XI',
  shortName: 'CHE',
  color: '#B45309',
  battingOrder: [
    'Ruturaj Gaikwad',
    'Devon Conway',
    'Ajinkya Rahane',
    'Shivam Dube',
    'Ravindra Jadeja',
    'Mahendra Dhoni',
    'Moeen Ali',
    'Shardul Thakur',
    'Deepak Pathirana',
    'Tushar Deshpande',
    'Maheesh Theekshana',
  ],
  bowlers: [
    'Deepak Pathirana',
    'Shardul Thakur',
    'Ravindra Jadeja',
    'Tushar Deshpande',
    'Maheesh Theekshana',
  ],
};

export const TEAM_HYDERABAD: TeamConfig = {
  name: 'Hyderabad Sunrisers',
  shortName: 'HYD',
  color: '#C2410C',
  battingOrder: [
    'Abhishek Sharma',
    'Travis Head',
    'Aiden Markram',
    'Heinrich Klaasen',
    'Nitish Reddy',
    'Abdul Samad',
    'Shahbaz Ahmed',
    'Pat Cummins',
    'Bhuvneshwar Kumar',
    'T Natarajan',
    'Mayank Markande',
  ],
  bowlers: [
    'Pat Cummins',
    'Bhuvneshwar Kumar',
    'T Natarajan',
    'Shahbaz Ahmed',
    'Mayank Markande',
  ],
};

export function seedInitialMatches(): void {
  const existingDemo = db.prepare('SELECT id FROM matches WHERE id = ?').get('demo');
  const now = new Date().toISOString();

  if (!existingDemo) {
    db.prepare(`
      INSERT INTO matches (
        id, title, short_title, venue, format, overs_limit, status, cycle,
        team_a_json, team_b_json, toss_summary, is_demo, latest_seq, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'demo',
      'Mumbai Mavericks vs Bengaluru Strikers',
      'MUM vs BLR',
      'Wankhede Stadium, Mumbai',
      'T10 Live',
      10,
      'live',
      1,
      JSON.stringify(TEAM_MUMBAI),
      JSON.stringify(TEAM_BENGALURU),
      'Mumbai Mavericks won the toss and elected to bat first',
      1,
      0,
      now
    );
  }

  const existingClassic = db.prepare('SELECT id FROM matches WHERE id = ?').get('che-hyd');
  if (!existingClassic) {
    db.prepare(`
      INSERT INTO matches (
        id, title, short_title, venue, format, overs_limit, status, cycle,
        team_a_json, team_b_json, toss_summary, is_demo, latest_seq, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'che-hyd',
      'Chennai Super XI vs Hyderabad Sunrisers',
      'CHE vs HYD',
      'M. A. Chidambaram Stadium, Chennai',
      'T5 Sprint',
      5,
      'live',
      1,
      JSON.stringify(TEAM_CHENNAI),
      JSON.stringify(TEAM_HYDERABAD),
      'Chennai Super XI won the toss and elected to bat first',
      0,
      0,
      now
    );
  }
}

function mapMatchRow(row: Record<string, unknown>): MatchRecord {
  return {
    id: String(row.id),
    title: String(row.title),
    shortTitle: String(row.short_title),
    venue: String(row.venue),
    format: String(row.format),
    oversLimit: Number(row.overs_limit),
    status: String(row.status) as MatchRecord['status'],
    cycle: Number(row.cycle),
    teamA: JSON.parse(String(row.team_a_json)) as TeamConfig,
    teamB: JSON.parse(String(row.team_b_json)) as TeamConfig,
    tossSummary: String(row.toss_summary),
    isDemo: Number(row.is_demo) === 1,
    latestSeq: Number(row.latest_seq),
    updatedAt: String(row.updated_at),
  };
}

function mapBallRow(row: Record<string, unknown>): BallEvent {
  return {
    seq: Number(row.seq),
    matchId: String(row.match_id),
    cycle: Number(row.cycle),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_num),
    ballInOver: Number(row.ball_in_over),
    legalBall: Number(row.is_legal) === 1,
    isLegal: Number(row.is_legal) === 1,
    runsBat: Number(row.runs_bat),
    runsExtra: Number(row.runs_extra),
    runsTotal: Number(row.runs_total),
    extraType: String(row.extra_type) as ExtraType,
    isWicket: Number(row.is_wicket) === 1,
    wicketType: row.wicket_type ? String(row.wicket_type) : null,
    dismissedBatter: row.dismissed_batter ? String(row.dismissed_batter) : null,
    batter: String(row.batter),
    nonStriker: String(row.non_striker),
    bowler: String(row.bowler),
    shotDescription: String(row.shot_description),
    commentary: row.commentary ? String(row.commentary) : null,
    commentaryStatus: String(row.commentary_status) as BallEvent['commentaryStatus'],
    label: String(row.label),
    scoreAfter: {
      runs: Number(row.score_runs_after),
      wickets: Number(row.score_wickets_after),
      overs: String(row.score_overs_after),
      legalBalls: Number(row.score_legal_balls_after),
    },
    createdAt: String(row.created_at),
  };
}

export function getMeta(key: string): string | null {
  const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function setMeta(key: string, value: string): void {
  db.prepare(`
    INSERT INTO app_meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

export function hasAnyAdmin(): boolean {
  const row = db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'`).get() as {
    cnt: number;
  };
  return row.cnt > 0;
}

export function findUserByEmail(email: string): (User & { passwordHash: string }) | null {
  const row = db
    .prepare('SELECT id, email, name, password_hash, role, created_at FROM users WHERE email = ?')
    .get(email.toLowerCase().trim()) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: String(row.role) as UserRole,
    passwordHash: String(row.password_hash),
    createdAt: String(row.created_at),
  };
}

export function findUserById(id: string): User | null {
  const row = db
    .prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: String(row.role) as UserRole,
    createdAt: String(row.created_at),
  };
}

export function createUser(params: {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
}): User {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, email, name, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    params.id,
    params.email.toLowerCase().trim(),
    params.name.trim(),
    params.passwordHash,
    params.role,
    now
  );
  return {
    id: params.id,
    email: params.email.toLowerCase().trim(),
    name: params.name.trim(),
    role: params.role,
    createdAt: now,
  };
}

export function listMatches(): MatchRecord[] {
  const rows = db.prepare('SELECT * FROM matches ORDER BY is_demo DESC, id ASC').all() as Array<
    Record<string, unknown>
  >;
  return rows.map(mapMatchRow);
}

export function getMatch(matchId: string): MatchRecord | null {
  const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapMatchRow(row) : null;
}

export function updateMatchState(
  matchId: string,
  patch: Partial<Pick<MatchRecord, 'status' | 'cycle' | 'latestSeq'>>
): void {
  const match = getMatch(matchId);
  if (!match) return;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE matches
    SET status = ?, cycle = ?, latest_seq = ?, updated_at = ?
    WHERE id = ?
  `).run(
    patch.status ?? match.status,
    patch.cycle ?? match.cycle,
    patch.latestSeq ?? match.latestSeq,
    now,
    matchId
  );
}

export function getBallsSince(matchId: string, sinceSeq: number, limit = 500): BallEvent[] {
  const rows = db
    .prepare(
      `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?`
    )
    .all(matchId, sinceSeq, limit) as Array<Record<string, unknown>>;
  return rows.map(mapBallRow);
}

export function getBallsForCycle(matchId: string, cycle: number): BallEvent[] {
  const rows = db
    .prepare(
      `SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC`
    )
    .all(matchId, cycle) as Array<Record<string, unknown>>;
  return rows.map(mapBallRow);
}

export function insertBall(ball: BallEvent): void {
  db.prepare(`
    INSERT INTO balls (
      match_id, seq, cycle, innings, over_num, ball_in_over, is_legal,
      runs_bat, runs_extra, runs_total, extra_type, is_wicket, wicket_type,
      dismissed_batter, batter, non_striker, bowler, shot_description,
      commentary, commentary_status, label,
      score_runs_after, score_wickets_after, score_overs_after, score_legal_balls_after,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ball.matchId,
    ball.seq,
    ball.cycle,
    ball.innings,
    ball.over,
    ball.ballInOver,
    ball.isLegal ? 1 : 0,
    ball.runsBat,
    ball.runsExtra,
    ball.runsTotal,
    ball.extraType,
    ball.isWicket ? 1 : 0,
    ball.wicketType,
    ball.dismissedBatter,
    ball.batter,
    ball.nonStriker,
    ball.bowler,
    ball.shotDescription,
    ball.commentary,
    ball.commentaryStatus,
    ball.label,
    ball.scoreAfter.runs,
    ball.scoreAfter.wickets,
    ball.scoreAfter.overs,
    ball.scoreAfter.legalBalls,
    ball.createdAt
  );
}

export function updateBallCommentary(
  matchId: string,
  seq: number,
  commentary: string,
  status: 'ready' | 'error'
): void {
  db.prepare(`
    UPDATE balls SET commentary = ?, commentary_status = ?
    WHERE match_id = ? AND seq = ?
  `).run(commentary, status, matchId, seq);
}

export function createPrediction(params: {
  id: string;
  matchId: string;
  cycle: number;
  userId: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
}): PredictionRecord {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO predictions (
      id, match_id, cycle, user_id, innings, over_num, bucket,
      status, actual_runs, actual_bucket, points_awarded, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, 0, ?)
  `).run(
    params.id,
    params.matchId,
    params.cycle,
    params.userId,
    params.innings,
    params.over,
    params.bucket,
    now
  );
  return {
    id: params.id,
    matchId: params.matchId,
    cycle: params.cycle,
    userId: params.userId,
    innings: params.innings,
    over: params.over,
    bucket: params.bucket,
    status: 'pending',
    actualRuns: null,
    actualBucket: null,
    pointsAwarded: 0,
    createdAt: now,
  };
}

export function getUserPredictions(
  matchId: string,
  userId: string,
  cycle?: number
): PredictionRecord[] {
  const rows = (
    cycle !== undefined
      ? db
          .prepare(
            `SELECT * FROM predictions WHERE match_id = ? AND user_id = ? AND cycle = ? ORDER BY innings DESC, over_num DESC`
          )
          .all(matchId, userId, cycle)
      : db
          .prepare(
            `SELECT * FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY cycle DESC, innings DESC, over_num DESC LIMIT 50`
          )
          .all(matchId, userId)
  ) as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    id: String(row.id),
    matchId: String(row.match_id),
    cycle: Number(row.cycle),
    userId: String(row.user_id),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_num),
    bucket: String(row.bucket) as PredictionBucket,
    status: String(row.status) as PredictionRecord['status'],
    actualRuns: row.actual_runs === null ? null : Number(row.actual_runs),
    actualBucket: row.actual_bucket ? (String(row.actual_bucket) as PredictionBucket) : null,
    pointsAwarded: Number(row.points_awarded),
    createdAt: String(row.created_at),
  }));
}

export function scorePendingPredictionsForOver(
  matchId: string,
  cycle: number,
  innings: 1 | 2,
  over: number,
  actualRuns: number,
  actualBucket: PredictionBucket,
  scoreFn: (predicted: PredictionBucket, actual: PredictionBucket) => number
): number {
  const pending = db
    .prepare(
      `SELECT id, bucket FROM predictions
       WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND status = 'pending'`
    )
    .all(matchId, cycle, innings, over) as Array<{ id: string; bucket: PredictionBucket }>;

  if (pending.length === 0) return 0;

  const updateStmt = db.prepare(`
    UPDATE predictions
    SET status = 'scored', actual_runs = ?, actual_bucket = ?, points_awarded = ?
    WHERE id = ?
  `);

  for (const pred of pending) {
    const pts = scoreFn(pred.bucket, actualBucket);
    updateStmt.run(actualRuns, actualBucket, pts, pred.id);
  }
  return pending.length;
}

export function getLeaderboard(matchId: string): LeaderboardEntry[] {
  const rows = db
    .prepare(
      `SELECT
        u.id as user_id,
        u.name as name,
        COALESCE(SUM(p.points_awarded), 0) as points,
        COALESCE(SUM(CASE WHEN p.points_awarded = 10 THEN 1 ELSE 0 END), 0) as exact_hits,
        COALESCE(SUM(CASE WHEN p.points_awarded = 3 THEN 1 ELSE 0 END), 0) as close_hits,
        COUNT(p.id) as total_predictions
      FROM predictions p
      INNER JOIN users u ON u.id = p.user_id
      WHERE p.match_id = ?
      GROUP BY u.id, u.name
      ORDER BY points DESC, exact_hits DESC, close_hits DESC, u.name ASC
      LIMIT 25`
    )
    .all(matchId) as Array<Record<string, unknown>>;

  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: String(row.user_id),
    name: String(row.name),
    points: Number(row.points),
    exactHits: Number(row.exact_hits),
    closeHits: Number(row.close_hits),
    totalPredictions: Number(row.total_predictions),
  }));
}

export function insertChatMessage(msg: ChatMessage): void {
  db.prepare(`
    INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(msg.id, msg.matchId, msg.userId, msg.userName, msg.userRole, msg.text, msg.createdAt);
}

export function getChatMessages(matchId: string, limit = 80): ChatMessage[] {
  const rows = db
    .prepare(
      `SELECT * FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC LIMIT ?`
    )
    .all(matchId, limit) as Array<Record<string, unknown>>;
  return rows.reverse().map((row) => ({
    id: String(row.id),
    matchId: String(row.match_id),
    userId: String(row.user_id),
    userName: String(row.user_name),
    userRole: String(row.user_role) as UserRole,
    text: String(row.text),
    createdAt: String(row.created_at),
  }));
}

export function saveInningsSummary(summary: InningsSummaryRecord): void {
  db.prepare(`
    INSERT INTO innings_summaries (
      id, match_id, cycle, innings, headline, highlights_json, score_line, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(match_id, cycle, innings) DO UPDATE SET
      headline = excluded.headline,
      highlights_json = excluded.highlights_json,
      score_line = excluded.score_line,
      created_at = excluded.created_at
  `).run(
    summary.id,
    summary.matchId,
    summary.cycle,
    summary.innings,
    summary.headline,
    JSON.stringify(summary.highlights),
    summary.scoreLine,
    summary.createdAt
  );
}

export function getInningsSummaries(matchId: string, cycle: number): InningsSummaryRecord[] {
  const rows = db
    .prepare(
      `SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC`
    )
    .all(matchId, cycle) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    matchId: String(row.match_id),
    cycle: Number(row.cycle),
    innings: Number(row.innings) as 1 | 2,
    headline: String(row.headline),
    highlights: JSON.parse(String(row.highlights_json)) as string[],
    scoreLine: String(row.score_line),
    createdAt: String(row.created_at),
  }));
}

export interface RelayEventRow {
  id: number;
  instanceId: string;
  matchId: string;
  payloadJson: string;
  createdAt: number;
}

export function getLatestRelayEventId(): number {
  const row = db.prepare('SELECT COALESCE(MAX(id), 0) as max_id FROM ws_events').get() as {
    max_id: number;
  };
  return Number(row.max_id);
}

export function insertRelayEvent(
  instanceId: string,
  matchId: string,
  payloadJson: string
): number {
  const result = db
    .prepare(
      'INSERT INTO ws_events (instance_id, match_id, payload_json, created_at) VALUES (?, ?, ?, ?)'
    )
    .run(instanceId, matchId, payloadJson, Date.now());
  return Number(result.lastInsertRowid);
}

export function getRelayEventsSince(
  afterId: number,
  excludeInstanceId: string,
  limit = 100
): RelayEventRow[] {
  const rows = db
    .prepare(
      'SELECT id, instance_id, match_id, payload_json, created_at FROM ws_events WHERE id > ? AND instance_id != ? ORDER BY id ASC LIMIT ?'
    )
    .all(afterId, excludeInstanceId, limit) as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    id: Number(row.id),
    instanceId: String(row.instance_id),
    matchId: String(row.match_id),
    payloadJson: String(row.payload_json),
    createdAt: Number(row.created_at),
  }));
}

export function pruneRelayEvents(keepLatest = 500): void {
  const maxId = getLatestRelayEventId();
  if (maxId <= keepLatest) return;
  db.prepare('DELETE FROM ws_events WHERE id <= ?').run(maxId - keepLatest);
}
