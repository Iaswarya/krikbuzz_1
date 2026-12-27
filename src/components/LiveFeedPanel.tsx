import React, { useMemo, useState } from 'react';
import type { BallEvent, InningsSummaryRecord, MatchScorecard } from '../types';

interface LiveFeedPanelProps {
  balls: BallEvent[];
  scorecard: MatchScorecard;
  summaries: InningsSummaryRecord[];
  viewMode: 'commentary' | 'scorecard';
  onViewModeChange: (mode: 'commentary' | 'scorecard') => void;
  replayedCount: number;
}

function outcomeTone(label: string, isWicket: boolean): string {
  if (isWicket || label === 'W' || label.includes('+W')) {
    return 'bg-[#C81E1E] text-white';
  }
  if (label === '6' || label.endsWith('+6')) {
    return 'bg-[#B45309] text-white';
  }
  if (label === '4' || label.endsWith('+4')) {
    return 'bg-[#0F6A3E] text-white';
  }
  if (label.startsWith('WD') || label.startsWith('NB')) {
    return 'bg-amber-100 text-amber-900 border border-amber-200';
  }
  if (label === '0') {
    return 'bg-[#ECEFED] text-[#4B5852]';
  }
  return 'bg-[#E3EAE5] text-[#0F1A14]';
}

export const LiveFeedPanel: React.FC<LiveFeedPanelProps> = ({
  balls,
  scorecard,
  summaries,
  viewMode,
  onViewModeChange,
  replayedCount,
}) => {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(scorecard.currentInnings);

  // Follow live innings smoothly when user hasn't manually switched
  const displayInnings =
    scorecard.innings.find((i) => i.innings === selectedInnings) ??
    scorecard.innings[scorecard.innings.length - 1];

  const feedDescending = useMemo(() => {
    return [...balls].sort((a, b) => b.seq - a.seq);
  }, [balls]);

  const maxOverRuns = useMemo(() => {
    if (!displayInnings) return 12;
    return Math.max(12, ...displayInnings.overSummaries.map((o) => o.runs));
  }, [displayInnings]);

  return (
    <div className="bg-white rounded-2xl border border-[#E2E5E2] overflow-hidden">
      {/* Sub-navigation bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#E2E5E2]">
        <div className="flex items-center gap-1 p-1 bg-[#F1F3F1] rounded-lg" role="tablist" aria-label="Match view">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'commentary'}
            onClick={() => onViewModeChange('commentary')}
            className={`min-h-[36px] px-3.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              viewMode === 'commentary'
                ? 'bg-white text-[#0F1A14] shadow-xs'
                : 'text-[#4B5852] hover:text-[#0F1A14]'
            }`}
          >
            Ball by ball
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'scorecard'}
            onClick={() => onViewModeChange('scorecard')}
            className={`min-h-[36px] px-3.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              viewMode === 'scorecard'
                ? 'bg-white text-[#0F1A14] shadow-xs'
                : 'text-[#4B5852] hover:text-[#0F1A14]'
            }`}
          >
            Scorecard
          </button>
        </div>

        <span className="text-xs font-mono tabular-nums text-[#5B6862] whitespace-nowrap">
          {replayedCount > 0 ? `Synced +${replayedCount} missed` : `Seq #${scorecard.latestSeq}`}
        </span>
      </div>

      {/* Commentary view */}
      {viewMode === 'commentary' && (
        <div className="divide-y divide-[#EEF0EE]">
          {/* AI Innings Summaries (G2) */}
          {summaries.length > 0 && (
            <div className="p-4 bg-[#F4F8F5] space-y-3">
              {summaries.map((sum) => (
                <div key={sum.id} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#0F1A14]">
                      Innings {sum.innings} summary · {sum.scoreLine}
                    </h3>
                    <span className="text-xs text-[#0F6A3E] font-medium">AI highlights</span>
                  </div>
                  <p className="text-sm text-[#24322A] font-medium">{sum.headline}</p>
                  <ul className="space-y-1 text-xs text-[#3C4B43] list-disc pl-4">
                    {sum.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {feedDescending.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-[#0F1A14]">Waiting for the opening delivery</p>
              <p className="mt-1 text-xs text-[#5B6862]">
                Balls stream in live via WebSocket as soon as the bowler runs in.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#EEF0EE] max-h-[620px] overflow-y-auto">
              {feedDescending.map((ball, index) => (
                <li
                  key={ball.seq}
                  className={`px-4 py-3.5 transition-colors hover:bg-[#FAFBF9] ${
                    index === 0 ? 'animate-feed-in' : ''
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5 w-11">
                      <span
                        className={`w-10 h-8 inline-flex items-center justify-center rounded-md text-xs font-mono font-semibold tabular-nums ${outcomeTone(
                          ball.label,
                          ball.isWicket
                        )}`}
                      >
                        {ball.label}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#65736C]">
                        {ball.over - 1}.{ball.ballInOver}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                        <p className="text-xs font-medium text-[#36443D]">
                          {ball.bowler} to <strong className="text-[#0F1A14]">{ball.batter}</strong>
                          <span className="text-[#87938D] mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[#5B6862]">
                            {ball.scoreAfter.runs}/{ball.scoreAfter.wickets}
                          </span>
                        </p>
                        <span className="text-[11px] font-mono tabular-nums text-[#87938D]">
                          Inn {ball.innings} · #{ball.seq}
                        </span>
                      </div>

                      <p className="mt-1 text-sm leading-relaxed text-[#1A261F]">
                        {ball.commentary ? (
                          ball.commentary
                        ) : (
                          <span className="text-[#6B7871]">
                            {ball.shotDescription}
                            {ball.runsTotal > 0 ? ` — ${ball.runsTotal} run${ball.runsTotal === 1 ? '' : 's'}.` : '.'}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Scorecard view */}
      {viewMode === 'scorecard' && displayInnings && (
        <div className="p-4 space-y-6">
          {scorecard.innings.length > 1 && (
            <div className="flex items-center gap-2 border-b border-[#EEF0EE] pb-3">
              {scorecard.innings.map((inn) => (
                <button
                  key={inn.innings}
                  type="button"
                  onClick={() => setSelectedInnings(inn.innings)}
                  className={`min-h-[38px] px-3.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    displayInnings.innings === inn.innings
                      ? 'bg-[#0F6A3E] text-white'
                      : 'bg-[#F1F3F1] text-[#3E4C45] hover:text-[#0F1A14]'
                  }`}
                >
                  {inn.battingShort} {inn.runs}/{inn.wickets} ({inn.overs})
                </button>
              ))}
            </div>
          )}

          {/* Batting table */}
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <h3 className="text-sm font-semibold text-[#0F1A14]">
                {displayInnings.battingTeam} batting
              </h3>
              <span className="font-mono text-xs tabular-nums text-[#5B6862]">
                {displayInnings.runs}/{displayInnings.wickets} ({displayInnings.overs} ov · RR {displayInnings.runRate.toFixed(2)})
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#E2E5E2] text-[11px] font-medium text-[#65736C]">
                    <th className="py-2 pr-3">Batter</th>
                    <th className="py-2 px-2 text-right">R</th>
                    <th className="py-2 px-2 text-right">B</th>
                    <th className="py-2 px-2 text-right">4s</th>
                    <th className="py-2 px-2 text-right">6s</th>
                    <th className="py-2 pl-2 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0EE]">
                  {displayInnings.batters.map((b) => (
                    <tr key={b.name} className={b.isAtCrease ? 'bg-[#F5FAF6]' : ''}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-[#0F1A14]">
                          {b.name}
                          {b.isOnStrike ? <span className="text-[#0F6A3E] ml-0.5">*</span> : null}
                        </div>
                        <div className="text-[11px] text-[#65736C]">
                          {b.isOut ? b.dismissal : b.isAtCrease ? 'not out' : 'batting'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums text-[#0F1A14]">
                        {b.runs}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#4B5852]">
                        {b.balls}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#4B5852]">
                        {b.fours}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#4B5852]">
                        {b.sixes}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-[#4B5852]">
                        {b.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6862] pt-2 border-t border-[#EEF0EE]">
              <span>
                Extras <strong className="font-mono text-[#0F1A14]">{displayInnings.extras.total}</strong>{' '}
                (w {displayInnings.extras.wides}, nb {displayInnings.extras.noBalls}, b {displayInnings.extras.byes}, lb {displayInnings.extras.legByes})
              </span>
              {!displayInnings.isComplete && (
                <span>
                  Current partnership:{' '}
                  <strong className="font-mono text-[#0F1A14]">
                    {displayInnings.currentPartnership.runs} ({displayInnings.currentPartnership.balls})
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Bowling table */}
          <div>
            <h3 className="text-sm font-semibold text-[#0F1A14] mb-2">
              {displayInnings.bowlingTeam} bowling
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#E2E5E2] text-[11px] font-medium text-[#65736C]">
                    <th className="py-2 pr-3">Bowler</th>
                    <th className="py-2 px-2 text-right">O</th>
                    <th className="py-2 px-2 text-right">M</th>
                    <th className="py-2 px-2 text-right">R</th>
                    <th className="py-2 px-2 text-right">W</th>
                    <th className="py-2 pl-2 text-right">Eco</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF0EE]">
                  {displayInnings.bowlers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-4 text-xs text-[#65736C]">
                        No deliveries bowled yet.
                      </td>
                    </tr>
                  ) : (
                    displayInnings.bowlers.map((b) => (
                      <tr key={b.name} className={b.isCurrent ? 'bg-[#F5FAF6]' : ''}>
                        <td className="py-2.5 pr-3 font-medium text-[#0F1A14]">
                          {b.name}
                          {b.isCurrent ? <span className="text-[#0F6A3E] ml-0.5">*</span> : null}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#4B5852]">
                          {b.overs}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#4B5852]">
                          {b.maidens}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#4B5852]">
                          {b.runs}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums text-[#0F1A14]">
                          {b.wickets}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-[#4B5852]">
                          {b.economy.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Over-by-over run bars */}
          {displayInnings.overSummaries.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-[#0F1A14] mb-3">Runs per over</h3>
              <div className="flex items-end gap-2 h-28 px-1 border-b border-[#E2E5E2] pb-1">
                {displayInnings.overSummaries.map((ov) => {
                  const pct = Math.max(10, Math.round((ov.runs / maxOverRuns) * 100));
                  return (
                    <div key={ov.over} className="flex-1 min-w-[26px] flex flex-col items-center justify-end h-full gap-1">
                      <span className="text-[11px] font-mono tabular-nums text-[#36443D]">
                        {ov.runs}
                      </span>
                      <div
                        className={`w-full max-w-[34px] rounded-t-md transition-all ${
                          ov.wickets > 0 ? 'bg-[#C81E1E]' : ov.complete ? 'bg-[#0F6A3E]' : 'bg-[#6FA888]'
                        }`}
                        style={{ height: `${pct}%` }}
                        title={`Over ${ov.over}: ${ov.runs} runs, ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'}`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-2 px-1 mt-1">
                {displayInnings.overSummaries.map((ov) => (
                  <span key={ov.over} className="flex-1 min-w-[26px] text-center text-[10px] font-mono tabular-nums text-[#65736C]">
                    O{ov.over}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Fall of wickets */}
          {displayInnings.fallOfWickets.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-[#0F1A14] mb-2">Fall of wickets</h3>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#3C4B43]">
                {displayInnings.fallOfWickets.map((f) => (
                  <span key={f.wicketNumber} className="tabular-nums">
                    <strong className="font-mono text-[#0F1A14]">
                      {f.score}-{f.wicketNumber}
                    </strong>{' '}
                    ({f.batter}, {f.overs})
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
