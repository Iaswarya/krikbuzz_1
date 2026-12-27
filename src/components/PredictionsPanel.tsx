import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Trophy } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import type {
  LeaderboardEntry,
  MatchScorecard,
  PredictionBucket,
  PredictionRecord,
  User,
} from '../types';

interface PredictionsPanelProps {
  matchId: string;
  scorecard: MatchScorecard;
  leaderboard: LeaderboardEntry[];
  user: User | null;
  token: string | null;
  onRequireAuth: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5 runs', hint: 'Tight over or wicket' },
  { value: '6-10', label: '6–10 runs', hint: 'Balanced scoring' },
  { value: '11+', label: '11+ runs', hint: 'Big hitting over' },
];

export const PredictionsPanel: React.FC<PredictionsPanelProps> = ({
  matchId,
  scorecard,
  leaderboard,
  user,
  token,
  onRequireAuth,
}) => {
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [submitting, setSubmitting] = useState<PredictionBucket | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadMine = useCallback(async () => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.getMyPredictions(matchId, token);
      setMyPredictions(res.predictions);
    } catch {
      // Ignore silent refresh failures
    }
  }, [matchId, token]);

  useEffect(() => {
    void loadMine();
  }, [loadMine, scorecard.latestSeq]);

  const targetInnings: 1 | 2 =
    scorecard.status === 'innings_break' ? 2 : scorecard.currentInnings;
  const targetOver = scorecard.nextPredictableOver;
  const existingForTarget =
    targetOver !== null
      ? myPredictions.find(
          (p) => p.innings === targetInnings && p.over === targetOver && p.cycle === scorecard.cycle
        ) ?? null
      : null;

  const isLocked =
    targetOver === null ||
    Boolean(scorecard.startedOvers[`${targetInnings}:${targetOver}`]) ||
    scorecard.status === 'completed';

  const handlePredict = async (bucket: PredictionBucket) => {
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    if (targetOver === null) return;

    setSubmitting(bucket);
    setFeedback(null);
    try {
      const res = await api.submitPrediction(
        matchId,
        { innings: targetInnings, over: targetOver, bucket },
        token
      );
      setMyPredictions((prev) => [res.prediction, ...prev]);
      setFeedback({
        type: 'ok',
        text: `Locked in ${bucket} runs for Innings ${targetInnings}, Over ${targetOver}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to save prediction.',
      });
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Predict next over */}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#0F1A14]">
              {targetOver !== null
                ? `Predict Innings ${targetInnings}, Over ${targetOver}`
                : 'Next over predictions closed'}
            </h3>
            <p className="text-xs text-[#5B6862]">
              10 pts exact bucket · 3 pts adjacent · locks when over begins
            </p>
          </div>
          {isLocked && (
            <span className="inline-flex items-center gap-1 text-xs text-[#65736C] font-medium whitespace-nowrap">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Locked
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {BUCKETS.map((b) => {
            const chosen = existingForTarget?.bucket === b.value;
            const disabled = Boolean(existingForTarget) || isLocked || submitting !== null;
            return (
              <button
                key={b.value}
                type="button"
                disabled={disabled}
                onClick={() => void handlePredict(b.value)}
                className={`min-h-[68px] p-2.5 rounded-xl border text-left transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  chosen
                    ? 'bg-[#0F6A3E] text-white border-[#0F6A3E]'
                    : disabled
                      ? 'bg-[#F4F6F4] text-[#83908A] border-[#E2E5E2]'
                      : 'bg-white text-[#0F1A14] border-[#D4DAD6] hover:border-[#0F6A3E] hover:bg-[#F5FAF6]'
                }`}
              >
                <div className="text-sm font-semibold font-mono tabular-nums">
                  {submitting === b.value ? 'Saving…' : b.label}
                </div>
                <div
                  className={`mt-0.5 text-[11px] leading-tight ${
                    chosen ? 'text-emerald-100' : 'text-[#65736C]'
                  }`}
                >
                  {chosen ? 'Picked' : b.hint}
                </div>
              </button>
            );
          })}
        </div>

        {!user && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="text-xs font-medium text-[#0F6A3E] hover:underline cursor-pointer"
          >
            Sign in to submit your prediction and climb the leaderboard
          </button>
        )}

        {feedback && (
          <p
            role="status"
            className={`text-xs font-medium ${
              feedback.type === 'ok' ? 'text-[#0F6A3E]' : 'text-[#C81E1E]'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {/* User's recent picks */}
      {user && myPredictions.length > 0 && (
        <div className="pt-4 border-t border-[#EEF0EE] space-y-2">
          <h4 className="text-xs font-semibold text-[#3C4B43]">Your picks</h4>
          <ul className="divide-y divide-[#F0F2F0] text-xs">
            {myPredictions.slice(0, 5).map((p) => (
              <li key={p.id} className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#24322A] tabular-nums">
                  Inn {p.innings}, Ov {p.over} ·{' '}
                  <strong className="font-mono text-[#0F1A14]">{p.bucket}</strong>
                </span>
                {p.status === 'scored' ? (
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      p.pointsAwarded === 10
                        ? 'text-[#0F6A3E]'
                        : p.pointsAwarded === 3
                          ? 'text-[#B45309]'
                          : 'text-[#65736C]'
                    }`}
                  >
                    Actual {p.actualRuns} ({p.actualBucket}) · +{p.pointsAwarded} pts
                  </span>
                ) : (
                  <span className="text-[#65736C]">Pending over</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Live leaderboard */}
      <div className="pt-4 border-t border-[#EEF0EE] space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#0F1A14] inline-flex items-center gap-1.5">
            <Trophy className="h-4 w-4 text-[#B45309]" aria-hidden="true" />
            Live leaderboard
          </h3>
          <span className="text-[11px] text-[#65736C] tabular-nums">
            {leaderboard.length} {leaderboard.length === 1 ? 'player' : 'players'}
          </span>
        </div>

        {leaderboard.length === 0 ? (
          <p className="text-xs text-[#65736C] py-3">
            No predictions yet. Be the first to call the next over.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E2E5E2] text-[11px] font-medium text-[#65736C]">
                  <th className="py-1.5 pr-2">#</th>
                  <th className="py-1.5 pr-2">Fan</th>
                  <th className="py-1.5 px-2 text-right">Exact</th>
                  <th className="py-1.5 px-2 text-right">Close</th>
                  <th className="py-1.5 pl-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F0]">
                {leaderboard.map((row) => (
                  <tr
                    key={row.userId}
                    className={user?.id === row.userId ? 'bg-[#F3F8F5]' : ''}
                  >
                    <td className="py-2 pr-2 font-mono tabular-nums text-[#65736C]">
                      {row.rank}
                    </td>
                    <td className="py-2 pr-2 font-medium text-[#0F1A14] truncate max-w-[140px]">
                      {row.name}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-[#4B5852]">
                      {row.exactHits}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-[#4B5852]">
                      {row.closeHits}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono font-semibold tabular-nums text-[#0F6A3E]">
                      {row.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
