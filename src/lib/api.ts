import type {
  AskResponse,
  BallEvent,
  ChatMessage,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  MatchScorecard,
  MatchSummaryItem,
  PredictionBucket,
  PredictionRecord,
  User,
} from '../types';

export interface MatchDetailPayload {
  match: Omit<MatchRecord, 'updatedAt'>;
  scorecard: MatchScorecard;
  summaries: InningsSummaryRecord[];
  recentBalls: BallEvent[];
  viewers: number;
}

const OFFLINE_CACHE_PREFIX = 'krikbuzz_offline_v1_';

export function saveOfflineSnapshot(matchId: string, data: MatchDetailPayload): void {
  try {
    localStorage.setItem(
      `${OFFLINE_CACHE_PREFIX}${matchId}`,
      JSON.stringify({ savedAt: new Date().toISOString(), data })
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function loadOfflineSnapshot(
  matchId: string
): { savedAt: string; data: MatchDetailPayload } | null {
  try {
    const raw = localStorage.getItem(`${OFFLINE_CACHE_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw) as { savedAt: string; data: MatchDetailPayload };
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly payload: Record<string, unknown>;

  constructor(status: number, message: string, payload: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function request<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...options, headers });
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  if (!res.ok) {
    const msg =
      typeof body.error === 'string'
        ? body.error
        : `Request failed with status ${res.status}`;
    throw new ApiError(res.status, msg, body);
  }

  return body as T;
}

export const api = {
  getAuthStatus: () =>
    request<{ adminConfigured: boolean; requiresEnvPasscode: boolean }>('/api/auth/status'),

  signup: (email: string, password: string, name: string) =>
    request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    }),

  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  claimAdmin: (params: { email: string; password: string; name: string; passcode?: string }) =>
    request<{ token: string; user: User }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  getMe: (token: string) => request<{ user: User }>('/api/auth/me', {}, token),

  listMatches: () => request<{ matches: MatchSummaryItem[] }>('/api/matches'),

  getMatchDetail: (matchId: string) =>
    request<MatchDetailPayload>(`/api/matches/${encodeURIComponent(matchId)}`),

  getBallsSince: (matchId: string, since: number) =>
    request<{ balls: BallEvent[]; latestSeq: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${encodeURIComponent(String(since))}`
    ),

  getLeaderboard: (matchId: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    ),

  getMyPredictions: (matchId: string, token: string) =>
    request<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      {},
      token
    ),

  submitPrediction: (
    matchId: string,
    body: { innings: 1 | 2; over: number; bucket: PredictionBucket },
    token: string
  ) =>
    request<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      token
    ),

  getChat: (matchId: string) =>
    request<{ messages: ChatMessage[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`
    ),

  sendChat: (matchId: string, text: string, token: string) =>
    request<{ message: ChatMessage }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      },
      token
    ),

  askMatch: (matchId: string, question: string) =>
    request<AskResponse>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  simulate: (
    matchId: string,
    action: 'ball' | 'wicket' | 'boundary' | 'six' | 'dot' | 'wide' | 'noball' | 'reset',
    token: string
  ) =>
    request<{ ball: BallEvent; scorecard: MatchScorecard }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
      token
    ),
};
