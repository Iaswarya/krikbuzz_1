import React, { useState } from 'react';
import { Bell, BellOff, Download, WifiOff } from 'lucide-react';
import type { ConnectionState } from '../hooks/useMatchStream';
import type { MatchRecord, MatchScorecard, MatchSummaryItem } from '../types';

interface ScoreboardHeroProps {
  matches: MatchSummaryItem[];
  selectedMatchId: string;
  onSelectMatch: (id: string) => void;
  match: Omit<MatchRecord, 'updatedAt'>;
  scorecard: MatchScorecard;
  viewers: number;
  connectionState: ConnectionState;
  offlineSavedAt: string | null;
  wicketAlertsEnabled: boolean;
  onToggleWicketAlerts: () => void;
  canInstallPWA: boolean;
  isIOS: boolean;
  onInstallPWA: () => void;
}

const HERO_IMAGE = '/src/assets/images/stadium_hero_banner_1798303705628.jpg';

function ballChipStyle(label: string, isWicket: boolean): string {
  if (isWicket || label === 'W' || label.includes('+W')) {
    return 'bg-[#C81E1E] text-white border-[#B91C1C]';
  }
  if (label === '6' || label.endsWith('+6')) {
    return 'bg-[#B45309] text-white border-[#92400E]';
  }
  if (label === '4' || label.endsWith('+4')) {
    return 'bg-[#0F6A3E] text-white border-[#0B5330]';
  }
  if (label.startsWith('WD') || label.startsWith('NB')) {
    return 'bg-amber-100 text-amber-900 border-amber-300';
  }
  if (label === '0') {
    return 'bg-white/15 text-white/85 border-white/25';
  }
  return 'bg-white/95 text-[#0F1A14] border-white/80';
}

export const ScoreboardHero: React.FC<ScoreboardHeroProps> = ({
  matches,
  selectedMatchId,
  onSelectMatch,
  match,
  scorecard,
  viewers,
  connectionState,
  offlineSavedAt,
  wicketAlertsEnabled,
  onToggleWicketAlerts,
  canInstallPWA,
  isIOS,
  onInstallPWA,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const activeInn =
    scorecard.currentInnings === 2 && scorecard.innings[1]
      ? scorecard.innings[1]
      : scorecard.innings[0];
  const prevInn = scorecard.currentInnings === 2 ? scorecard.innings[0] : null;

  const currentOverSummary =
    activeInn.overSummaries.find((o) => o.over === scorecard.activeOver) ??
    activeInn.overSummaries[activeInn.overSummaries.length - 1] ??
    null;

  const atCrease = activeInn.batters.filter((b) => b.isAtCrease);
  const currentBowler = activeInn.bowlers.find((b) => b.isCurrent) ?? activeInn.bowlers[activeInn.bowlers.length - 1];

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden rounded-2xl bg-[#0D2117] text-white border border-[#1E3A2B]"
    >
      {/* Background stadium photography with contrast scrim */}
      {!imgFailed && (
        <img
          src={HERO_IMAGE}
          alt="Sunlit cricket stadium outfield"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 h-full w-full object-cover object-center opacity-40"
        />
      )}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(105deg, rgba(11,26,18,0.95) 0%, rgba(11,26,18,0.84) 55%, rgba(15,42,27,0.72) 100%)',
        }}
      />

      <div className="relative z-10 p-4 sm:p-6">
        {/* Top metadata + match switcher row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/12">
          <div className="flex flex-wrap items-center gap-2 text-xs text-white/80">
            {connectionState === 'live' ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
                Live
              </span>
            ) : connectionState === 'offline' ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Offline
              </span>
            ) : (
              <span className="font-semibold text-amber-300">
                {connectionState === 'reconnecting' ? 'Reconnecting' : 'Connecting'}
              </span>
            )}
            <span aria-hidden="true" className="text-white/35">·</span>
            <span>{match.format}</span>
            <span aria-hidden="true" className="text-white/35">·</span>
            <span className="truncate max-w-[200px] sm:max-w-none">{match.venue}</span>
            <span aria-hidden="true" className="hidden sm:inline text-white/35">·</span>
            <span className="hidden sm:inline font-mono tabular-nums text-white/75">
              {viewers} watching
            </span>
          </div>

          <div className="flex items-center gap-2">
            {matches.length > 1 && (
              <div
                className="flex items-center gap-1 rounded-lg bg-white/10 p-0.5"
                role="tablist"
                aria-label="Switch match"
              >
                {matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={m.id === selectedMatchId}
                    onClick={() => onSelectMatch(m.id)}
                    className={`min-h-[34px] px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      m.id === selectedMatchId
                        ? 'bg-white text-[#0F1A14]'
                        : 'text-white/80 hover:text-white'
                    }`}
                  >
                    {m.shortTitle}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={onToggleWicketAlerts}
              title={wicketAlertsEnabled ? 'Disable wicket notifications' : 'Enable wicket notifications'}
              aria-label={wicketAlertsEnabled ? 'Disable wicket notifications' : 'Enable wicket notifications'}
              aria-pressed={wicketAlertsEnabled}
              className={`min-h-[36px] min-w-[36px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                wicketAlertsEnabled
                  ? 'bg-[#C81E1E] text-white'
                  : 'bg-white/12 text-white/90 hover:bg-white/20'
              }`}
            >
              {wicketAlertsEnabled ? (
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{wicketAlertsEnabled ? 'Alerts on' : 'Wicket alerts'}</span>
            </button>

            {(canInstallPWA || isIOS) && (
              <button
                type="button"
                onClick={onInstallPWA}
                className="min-h-[36px] px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-white/12 text-xs font-medium text-white hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Install app</span>
              </button>
            )}
          </div>
        </div>

        {/* Main score + live crease split */}
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-end">
          <div className="lg:col-span-7">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h1
                className="text-lg sm:text-xl font-semibold tracking-tight text-white/90"
                style={{ fontFamily: 'var(--font-sans)' }}
              >
                {activeInn.battingTeam}
              </h1>
              {prevInn && (
                <span className="font-mono text-xs tabular-nums text-white/70">
                  {prevInn.battingShort} {prevInn.runs}/{prevInn.wickets} ({prevInn.overs})
                </span>
              )}
            </div>

            <div className="mt-1 flex items-baseline gap-3 sm:gap-4" key={scorecard.latestSeq}>
              <span
                className="text-[3.4rem] sm:text-[4.6rem] leading-none font-bold tracking-tight tabular-nums animate-score-pop"
                style={{ fontFamily: 'var(--font-display)' }}
                aria-live="polite"
              >
                {activeInn.runs}/{activeInn.wickets}
              </span>
              <div className="flex flex-col">
                <span className="font-mono text-lg sm:text-2xl font-medium tabular-nums text-emerald-300 leading-tight">
                  {activeInn.overs}
                  <span className="text-sm sm:text-base text-white/60"> / {scorecard.oversLimit}</span>
                </span>
                <span className="text-xs text-white/75 tabular-nums">
                  CRR {activeInn.runRate.toFixed(2)}
                  {activeInn.requiredRate !== null && scorecard.status !== 'completed'
                    ? ` · RRR ${activeInn.requiredRate.toFixed(2)}`
                    : ''}
                </span>
              </div>
            </div>

            <p className="mt-2 text-sm text-white/85">
              {scorecard.status === 'completed' && scorecard.resultText
                ? scorecard.resultText
                : activeInn.target !== null && activeInn.requiredRuns !== null
                  ? `Need ${activeInn.requiredRuns} runs in ${activeInn.ballsRemaining} balls to win (Target ${activeInn.target})`
                  : match.tossSummary}
            </p>
            {offlineSavedAt && (
              <p className="mt-1 text-xs text-amber-300">
                Showing cached scorecard from {new Date(offlineSavedAt).toLocaleTimeString()}
              </p>
            )}
          </div>

          {/* Right column: batters at crease, current bowler, this over */}
          <div className="lg:col-span-5 space-y-3 lg:border-l lg:border-white/12 lg:pl-5">
            <div className="grid grid-cols-2 gap-3 text-xs">
              {atCrease.length > 0 ? (
                atCrease.slice(0, 2).map((b) => (
                  <div key={b.name} className="min-w-0">
                    <div className="flex items-center gap-1 text-white/75 truncate">
                      <span className="truncate font-medium text-white">
                        {b.name}
                        {b.isOnStrike ? '*' : ''}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-sm tabular-nums text-emerald-200">
                      {b.runs}
                      <span className="text-white/60 text-xs"> ({b.balls})</span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="col-span-2 text-white/70">
                  {scorecard.status === 'completed' ? 'Innings concluded' : 'Awaiting next batter'}
                </div>
              )}
            </div>

            {currentBowler && (
              <div className="flex items-center justify-between text-xs pt-2 border-t border-white/10">
                <span className="text-white/75 truncate">
                  Bowling: <strong className="text-white font-medium">{currentBowler.name}</strong>
                </span>
                <span className="font-mono tabular-nums text-white/90 shrink-0 ml-2">
                  {currentBowler.wickets}/{currentBowler.runs} ({currentBowler.overs})
                </span>
              </div>
            )}

            {/* Current over delivery strip */}
            <div className="flex items-center gap-2 pt-2 border-t border-white/10">
              <span className="text-xs text-white/70 whitespace-nowrap shrink-0 tabular-nums">
                Over {currentOverSummary?.over ?? scorecard.activeOver}
              </span>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {currentOverSummary && currentOverSummary.balls.length > 0 ? (
                  currentOverSummary.balls.map((b) => (
                    <span
                      key={b.seq}
                      className={`min-w-[28px] h-7 px-1.5 inline-flex items-center justify-center rounded-md border text-[11px] font-mono font-semibold tabular-nums shrink-0 ${ballChipStyle(b.label, b.isWicket)}`}
                    >
                      {b.label}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-white/55">New over about to begin</span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
