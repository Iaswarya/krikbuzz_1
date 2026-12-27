import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  loadOfflineSnapshot,
  saveOfflineSnapshot,
  type MatchDetailPayload,
} from '../lib/api';
import type {
  BallEvent,
  ChatMessage,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  MatchScorecard,
  PredictionBucket,
  ServerWsMessage,
} from '../types';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface ScoredOverToast {
  innings: 1 | 2;
  over: number;
  actualRuns: number;
  actualBucket: PredictionBucket;
}

function playWicketChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.18);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  } catch {
    // Ignore autoplay errors
  }
}

export function useMatchStream(matchId: string, wicketAlertsEnabled: boolean) {
  const [match, setMatch] = useState<Omit<MatchRecord, 'updatedAt'> | null>(null);
  const [scorecard, setScorecard] = useState<MatchScorecard | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [summaries, setSummaries] = useState<InningsSummaryRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [viewers, setViewers] = useState<number>(1);
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [offlineSavedAt, setOfflineSavedAt] = useState<string | null>(null);
  const [lastWicketBanner, setLastWicketBanner] = useState<string | null>(null);
  const [lastScoredOver, setLastScoredOver] = useState<ScoredOverToast | null>(null);
  const [replayedCount, setReplayedCount] = useState<number>(0);

  const lastSeqRef = useRef<number>(0);
  const matchRef = useRef<Omit<MatchRecord, 'updatedAt'> | null>(null);
  const ballsMapRef = useRef<Map<number, BallEvent>>(new Map());
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef<number>(0);
  const wicketAlertsRef = useRef<boolean>(wicketAlertsEnabled);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    wicketAlertsRef.current = wicketAlertsEnabled;
  }, [wicketAlertsEnabled]);

  useEffect(() => {
    matchRef.current = match;
  }, [match]);

  const notifyWicket = useCallback((ball: BallEvent) => {
    const label = `${ball.dismissedBatter ?? ball.batter} (${ball.wicketType ?? 'out'}) off ${ball.bowler} — ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}`;
    setLastWicketBanner(label);
    window.setTimeout(() => {
      if (mountedRef.current) {
        setLastWicketBanner((curr) => (curr === label ? null : curr));
      }
    }, 5500);

    if (wicketAlertsRef.current) {
      playWicketChime();
      if (
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification('WICKET · Krikbuzz Live', {
            body: label,
            tag: `wicket-${ball.matchId}-${ball.seq}`,
          });
        } catch {
          // Notification constructor may be restricted inside some sandboxed iframes
        }
      }
    }
  }, []);

  const persistSnapshot = useCallback(
    (
      nextMatch: Omit<MatchRecord, 'updatedAt'> | null,
      nextScorecard: MatchScorecard | null,
      nextSummaries: InningsSummaryRecord[],
      nextBalls: BallEvent[],
      nextViewers: number
    ) => {
      if (!nextMatch || !nextScorecard) return;
      const payload: MatchDetailPayload = {
        match: nextMatch,
        scorecard: nextScorecard,
        summaries: nextSummaries,
        recentBalls: nextBalls.slice(-40),
        viewers: nextViewers,
      };
      saveOfflineSnapshot(matchId, payload);
      setOfflineSavedAt(null);
    },
    [matchId]
  );

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setError(null);
    ballsMapRef.current.clear();
    lastSeqRef.current = 0;

    try {
      const [detail, lb, chat] = await Promise.all([
        api.getMatchDetail(matchId),
        api.getLeaderboard(matchId),
        api.getChat(matchId),
      ]);

      if (!mountedRef.current) return;

      setMatch(detail.match);
      matchRef.current = detail.match;
      setScorecard(detail.scorecard);
      setSummaries(detail.summaries);
      setViewers(detail.viewers || 1);
      setLeaderboard(lb.leaderboard);
      setChatMessages(chat.messages);

      for (const b of detail.recentBalls) {
        ballsMapRef.current.set(b.seq, b);
        if (b.seq > lastSeqRef.current) lastSeqRef.current = b.seq;
      }
      if (detail.match.latestSeq > lastSeqRef.current) {
        lastSeqRef.current = detail.match.latestSeq;
      }

      const sortedBalls = [...ballsMapRef.current.values()].sort((a, b) => a.seq - b.seq);
      setBalls(sortedBalls);
      saveOfflineSnapshot(matchId, detail);
      setOfflineSavedAt(null);
      setLoading(false);
    } catch (err) {
      if (!mountedRef.current) return;
      const cached = loadOfflineSnapshot(matchId);
      if (cached) {
        setMatch(cached.data.match);
        matchRef.current = cached.data.match;
        setScorecard(cached.data.scorecard);
        setSummaries(cached.data.summaries);
        setBalls(cached.data.recentBalls);
        setOfflineSavedAt(cached.savedAt);
        setConnectionState('offline');
        setLoading(false);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load match data.');
        setLoading(false);
      }
    }
  }, [matchId]);

  const connectWebSocket = useCallback(() => {
    if (!mountedRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${encodeURIComponent(String(lastSeqRef.current))}`;

    const isRetry = retryAttemptRef.current > 0;
    setConnectionState(isRetry ? 'reconnecting' : 'connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      setConnectionState('offline');
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      if (!mountedRef.current) return;
      retryAttemptRef.current = 0;
      setConnectionState('live');
    };

    ws.onmessage = (event) => {
      if (!mountedRef.current) return;
      let msg: ServerWsMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerWsMessage;
      } catch {
        return;
      }

      if (msg.type === 'connected') {
        setViewers(msg.viewers);
        if (msg.replayedCount > 0) {
          setReplayedCount(msg.replayedCount);
          window.setTimeout(() => {
            if (mountedRef.current) setReplayedCount(0);
          }, 3500);
        }
        return;
      }

      if (msg.type === 'viewers') {
        setViewers(msg.viewers);
        return;
      }

      if (msg.type === 'ball') {
        const alreadyKnown = ballsMapRef.current.has(msg.seq);
        ballsMapRef.current.set(msg.seq, msg.ball);
        if (msg.seq > lastSeqRef.current) {
          lastSeqRef.current = msg.seq;
        }
        // Only show current match cycle balls in feed for crisp scoreboard sync
        const cycleBalls = [...ballsMapRef.current.values()]
          .filter((b) => b.cycle === msg.scorecard.cycle)
          .sort((a, b) => a.seq - b.seq);

        setBalls(cycleBalls);
        setScorecard(msg.scorecard);
        setMatch((prev) =>
          prev
            ? {
                ...prev,
                cycle: msg.scorecard.cycle,
                status: msg.scorecard.status,
                latestSeq: Math.max(prev.latestSeq, msg.seq),
              }
            : prev
        );

        if (!alreadyKnown && msg.ball.isWicket) {
          notifyWicket(msg.ball);
        }

        setOfflineSavedAt(null);
        return;
      }

      if (msg.type === 'commentary') {
        const existing = ballsMapRef.current.get(msg.seq);
        if (existing) {
          const updated: BallEvent = {
            ...existing,
            commentary: msg.commentary,
            commentaryStatus: msg.commentaryStatus,
          };
          ballsMapRef.current.set(msg.seq, updated);
          setBalls((prev) =>
            prev.map((b) => (b.seq === msg.seq ? updated : b))
          );
        }
        return;
      }

      if (msg.type === 'sync') {
        setScorecard(msg.scorecard);
        setSummaries(msg.summaries);
        if (msg.viewers > 0) setViewers(msg.viewers);
        if (msg.latestSeq > lastSeqRef.current) {
          lastSeqRef.current = msg.latestSeq;
        }
        const cycleBalls = [...ballsMapRef.current.values()]
          .filter((b) => b.cycle === msg.scorecard.cycle)
          .sort((a, b) => a.seq - b.seq);
        setBalls(cycleBalls);
        persistSnapshot(matchRef.current, msg.scorecard, msg.summaries, cycleBalls, msg.viewers);
        return;
      }

      if (msg.type === 'chat') {
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === msg.message.id)) return prev;
          return [...prev.slice(-99), msg.message];
        });
        return;
      }

      if (msg.type === 'leaderboard') {
        setLeaderboard(msg.leaderboard);
        if (msg.scoredOver) {
          setLastScoredOver(msg.scoredOver);
          window.setTimeout(() => {
            if (mountedRef.current) setLastScoredOver(null);
          }, 5000);
        }
        return;
      }

      if (msg.type === 'innings_summary') {
        setSummaries((prev) => {
          const filtered = prev.filter((s) => s.innings !== msg.summary.innings || s.cycle !== msg.summary.cycle);
          return [...filtered, msg.summary].sort((a, b) => a.innings - b.innings);
        });
      }
    };

    ws.onclose = () => {
      if (!mountedRef.current) return;
      wsRef.current = null;
      if (!navigator.onLine) {
        setConnectionState('offline');
      } else {
        setConnectionState('reconnecting');
      }
      const delay = Math.min(8000, 900 * Math.pow(1.6, retryAttemptRef.current));
      retryAttemptRef.current += 1;
      reconnectTimerRef.current = window.setTimeout(() => {
        connectWebSocket();
      }, delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [matchId, notifyWicket, persistSnapshot]);

  useEffect(() => {
    mountedRef.current = true;
    void (async () => {
      await loadInitialData();
      connectWebSocket();
    })();

    const handleOnline = () => {
      retryAttemptRef.current = 0;
      connectWebSocket();
    };
    const handleOffline = () => {
      setConnectionState('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      mountedRef.current = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [loadInitialData, connectWebSocket]);

  const appendChatMessageOptimisticSafe = useCallback((msg: ChatMessage) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev.slice(-99), msg];
    });
  }, []);

  return {
    match,
    scorecard,
    balls,
    summaries,
    leaderboard,
    chatMessages,
    viewers,
    connectionState,
    loading,
    error,
    offlineSavedAt,
    lastWicketBanner,
    lastScoredOver,
    replayedCount,
    latestSeq: lastSeqRef.current,
    reload: loadInitialData,
    appendChatMessageOptimisticSafe,
  };
}
