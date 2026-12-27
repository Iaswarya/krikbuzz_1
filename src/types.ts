export type UserRole = 'fan' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt?: string;
}

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface TeamConfig {
  name: string;
  shortName: string;
  color: string;
  battingOrder: string[];
  bowlers: string[];
}

export interface MatchRecord {
  id: string;
  title: string;
  shortTitle: string;
  venue: string;
  format: string;
  oversLimit: number;
  status: 'live' | 'innings_break' | 'completed';
  cycle: number;
  teamA: TeamConfig;
  teamB: TeamConfig;
  tossSummary: string;
  isDemo: boolean;
  latestSeq: number;
  updatedAt: string;
}

export interface BallEvent {
  seq: number;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number; // 1-indexed cricket over number (1..oversLimit)
  ballInOver: number; // 1-indexed legal ball within over (0 for extra before legal count? we store display index 1..6 for legal, last legal+1 for extra)
  legalBall: boolean;
  isLegal: boolean;
  runsBat: number;
  runsExtra: number;
  runsTotal: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: string | null;
  dismissedBatter: string | null;
  batter: string;
  nonStriker: string;
  bowler: string;
  shotDescription: string;
  commentary: string | null;
  commentaryStatus: 'pending' | 'ready' | 'error';
  label: string; // "0", "1", "4", "6", "W", "WD", "NB+4", etc.
  scoreAfter: {
    runs: number;
    wickets: number;
    overs: string;
    legalBalls: number;
  };
  createdAt: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
  isOnStrike: boolean;
  isAtCrease: boolean;
  order: number;
}

export interface BowlerStats {
  name: string;
  overs: string;
  legalBalls: number;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  wides: number;
  noBalls: number;
  isCurrent: boolean;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  overs: string;
  batter: string;
  bowler: string;
  wicketType: string;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  complete: boolean;
  bucket: PredictionBucket;
  balls: Array<{
    seq: number;
    label: string;
    runsTotal: number;
    isWicket: boolean;
    isLegal: boolean;
  }>;
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeam: string;
  battingShort: string;
  bowlingTeam: string;
  bowlingShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  requiredRuns: number | null;
  requiredRate: number | null;
  ballsRemaining: number;
  isComplete: boolean;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  overSummaries: OverSummary[];
  currentPartnership: {
    runs: number;
    balls: number;
  };
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
}

export interface MatchScorecard {
  matchId: string;
  cycle: number;
  status: 'live' | 'innings_break' | 'completed';
  currentInnings: 1 | 2;
  target: number | null;
  resultText: string | null;
  oversLimit: number;
  latestSeq: number;
  lastBallLabel: string | null;
  innings: InningsScorecard[];
  activeOver: number;
  nextPredictableOver: number | null;
  startedOvers: Record<string, boolean>; // key: `${innings}:${over}`
  completedOvers: Record<string, boolean>;
}

export interface InningsSummaryRecord {
  id: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  headline: string;
  highlights: string[];
  scoreLine: string;
  createdAt: string;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  cycle: number;
  userId: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'scored';
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  pointsAwarded: number;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  closeHits: number;
  totalPredictions: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
}

export interface MatchSummaryItem {
  id: string;
  title: string;
  shortTitle: string;
  venue: string;
  format: string;
  oversLimit: number;
  status: 'live' | 'innings_break' | 'completed';
  isDemo: boolean;
  cycle: number;
  latestSeq: number;
  tossSummary: string;
  teamA: { name: string; shortName: string; color: string };
  teamB: { name: string; shortName: string; color: string };
  headlineScore: {
    battingShort: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    target: number | null;
    resultText: string | null;
  };
}

export interface AskResponse {
  answer: string;
  refused: boolean;
  generatedAt: string;
  dataPoints: {
    score: string;
    overs: string;
    latestSeq: number;
  };
}

export type ServerWsMessage =
  | {
      type: 'connected';
      matchId: string;
      latestSeq: number;
      replayedCount: number;
      viewers: number;
    }
  | {
      type: 'ball';
      matchId: string;
      seq: number;
      ball: BallEvent;
      scorecard: MatchScorecard;
    }
  | {
      type: 'sync';
      matchId: string;
      latestSeq: number;
      scorecard: MatchScorecard;
      summaries: InningsSummaryRecord[];
      viewers: number;
    }
  | {
      type: 'commentary';
      matchId: string;
      seq: number;
      commentary: string;
      commentaryStatus: 'ready' | 'error';
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessage;
    }
  | {
      type: 'leaderboard';
      matchId: string;
      leaderboard: LeaderboardEntry[];
      scoredOver?: {
        innings: 1 | 2;
        over: number;
        actualRuns: number;
        actualBucket: PredictionBucket;
      };
    }
  | {
      type: 'innings_summary';
      matchId: string;
      summary: InningsSummaryRecord;
    }
  | {
      type: 'viewers';
      matchId: string;
      viewers: number;
    };
