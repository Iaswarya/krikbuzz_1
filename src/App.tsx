import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ClipboardList,
  LogOut,
  MessageSquare,
  Mic,
  Target,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import { AdminControls } from './components/AdminControls';
import { AskPanel } from './components/AskPanel';
import { AuthModal } from './components/AuthModal';
import { ChatPanel } from './components/ChatPanel';
import { LiveFeedPanel } from './components/LiveFeedPanel';
import { PredictionsPanel } from './components/PredictionsPanel';
import { ScoreboardHero } from './components/ScoreboardHero';
import { useMatchStream } from './hooks/useMatchStream';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { api } from './lib/api';
import type { MatchSummaryItem, User } from './types';

type DesktopRailTab = 'predict' | 'chat' | 'ask';
type MobileTab = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';

export default function App() {
  const [matches, setMatches] = useState<MatchSummaryItem[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [desktopFeedMode, setDesktopFeedMode] = useState<'commentary' | 'scorecard'>('commentary');
  const [desktopRailTab, setDesktopRailTab] = useState<DesktopRailTab>('predict');
  const [mobileTab, setMobileTab] = useState<MobileTab>('live');

  // Keep auth token strictly in React memory
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const stream = useMatchStream(selectedMatchId, wicketAlertsEnabled);

  useEffect(() => {
    void api
      .listMatches()
      .then((res) => setMatches(res.matches))
      .catch(() => {
        // Keep selected match working from cache / direct fetch
      });
  }, [stream.latestSeq]);

  const handleToggleWicketAlerts = useCallback(async () => {
    if (wicketAlertsEnabled) {
      setWicketAlertsEnabled(false);
      return;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // Fall back to in-app visual banner + chime
      }
    }
    setWicketAlertsEnabled(true);
  }, [wicketAlertsEnabled]);

  const handleInstallPWA = useCallback(() => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  }, [isInstallable, isIOS, install]);

  const handleDesktopNav = (target: 'live' | 'scorecard' | 'predict' | 'chat' | 'ask') => {
    if (target === 'live') {
      setDesktopFeedMode('commentary');
      setMobileTab('live');
    } else if (target === 'scorecard') {
      setDesktopFeedMode('scorecard');
      setMobileTab('scorecard');
    } else {
      setDesktopRailTab(target);
      setMobileTab(target);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F5] text-[#0F1A14] flex flex-col">
      {/* Three-zone top bar contract */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-[#E2E5E2]">
        <div className="max-w-[1360px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              handleDesktopNav('live');
            }}
            className="text-xl font-bold tracking-tight text-[#0F1A14] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Krikbuzz Live
          </a>

          <nav
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#4B5852]"
            aria-label="Primary navigation"
          >
            <button
              type="button"
              onClick={() => handleDesktopNav('live')}
              className={`hover:text-[#0F1A14] transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
                desktopFeedMode === 'commentary'
                  ? 'text-[#0F6A3E] border-b-2 border-[#0F6A3E]'
                  : ''
              }`}
            >
              Live feed
            </button>
            <button
              type="button"
              onClick={() => handleDesktopNav('scorecard')}
              className={`hover:text-[#0F1A14] transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
                desktopFeedMode === 'scorecard'
                  ? 'text-[#0F6A3E] border-b-2 border-[#0F6A3E]'
                  : ''
              }`}
            >
              Scorecard
            </button>
            <button
              type="button"
              onClick={() => handleDesktopNav('predict')}
              className={`hover:text-[#0F1A14] transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
                desktopRailTab === 'predict'
                  ? 'text-[#0F6A3E] border-b-2 border-[#0F6A3E]'
                  : ''
              }`}
            >
              Predict
            </button>
            <button
              type="button"
              onClick={() => handleDesktopNav('chat')}
              className={`hover:text-[#0F1A14] transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
                desktopRailTab === 'chat'
                  ? 'text-[#0F6A3E] border-b-2 border-[#0F6A3E]'
                  : ''
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => handleDesktopNav('ask')}
              className={`hover:text-[#0F1A14] transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
                desktopRailTab === 'ask'
                  ? 'text-[#0F6A3E] border-b-2 border-[#0F6A3E]'
                  : ''
              }`}
            >
              Ask match
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs font-medium text-[#24322A] truncate max-w-[140px]">
                  {user.name}
                  {user.role === 'admin' ? ' · Admin' : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setToken(null);
                    setUser(null);
                  }}
                  aria-label="Sign out"
                  className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-[#D4DAD6] bg-white text-xs font-semibold text-[#24322A] hover:bg-[#F4F6F4] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0F6A3E] text-white text-xs font-semibold hover:bg-[#0B5330] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <UserIcon className="h-3.5 w-3.5" aria-hidden="true" />
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main viewport */}
      <main id="top" className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 pt-4 pb-24 md:pb-8 space-y-4">
        {/* Live wicket banner toast */}
        {stream.lastWicketBanner && (
          <div
            role="alert"
            className="rounded-xl bg-[#C81E1E] text-white px-4 py-2.5 text-sm font-medium flex items-center justify-between gap-3 animate-feed-in"
          >
            <span>WICKET — {stream.lastWicketBanner}</span>
          </div>
        )}

        {/* Scored over banner */}
        {stream.lastScoredOver && (
          <div
            role="status"
            className="rounded-xl bg-[#0F6A3E] text-white px-4 py-2.5 text-sm font-medium animate-feed-in"
          >
            Over {stream.lastScoredOver.over} (Inn {stream.lastScoredOver.innings}) finished on{' '}
            {stream.lastScoredOver.actualRuns} runs ({stream.lastScoredOver.actualBucket}) — leaderboard updated.
          </div>
        )}

        {stream.loading && !stream.scorecard ? (
          <div className="space-y-4" aria-busy="true">
            <div className="h-48 rounded-2xl bg-[#E5EAE6] animate-pulse" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 h-96 rounded-2xl bg-[#E5EAE6] animate-pulse" />
              <div className="lg:col-span-5 h-96 rounded-2xl bg-[#E5EAE6] animate-pulse" />
            </div>
          </div>
        ) : stream.error && !stream.scorecard ? (
          <div className="rounded-2xl bg-white border border-[#E2E5E2] p-8 text-center">
            <p className="text-base font-semibold text-[#0F1A14]">Could not load live match</p>
            <p className="mt-1 text-sm text-[#5B6862]">{stream.error}</p>
            <button
              type="button"
              onClick={() => void stream.reload()}
              className="mt-4 min-h-[42px] px-5 rounded-xl bg-[#0F6A3E] text-white text-sm font-semibold hover:bg-[#0B5330] cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : stream.match && stream.scorecard ? (
          <>
            <ScoreboardHero
              matches={matches}
              selectedMatchId={selectedMatchId}
              onSelectMatch={(id) => {
                setSelectedMatchId(id);
                setDesktopFeedMode('commentary');
              }}
              match={stream.match}
              scorecard={stream.scorecard}
              viewers={stream.viewers}
              connectionState={stream.connectionState}
              offlineSavedAt={stream.offlineSavedAt}
              wicketAlertsEnabled={wicketAlertsEnabled}
              onToggleWicketAlerts={() => void handleToggleWicketAlerts()}
              canInstallPWA={!isInstalled && isInstallable}
              isIOS={!isInstalled && isIOS}
              onInstallPWA={handleInstallPWA}
            />

            {/* Admin-only simulation controls */}
            {user?.role === 'admin' && token && (
              <AdminControls matchId={selectedMatchId} token={token} />
            )}

            {/* Desktop 2-column layout */}
            <div className="hidden md:grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-7">
                <LiveFeedPanel
                  balls={stream.balls}
                  scorecard={stream.scorecard}
                  summaries={stream.summaries}
                  viewMode={desktopFeedMode}
                  onViewModeChange={setDesktopFeedMode}
                  replayedCount={stream.replayedCount}
                />
              </div>

              <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E5E2] overflow-hidden">
                <div
                  className="flex items-center gap-1 p-2 border-b border-[#E2E5E2] bg-[#FAFBF9]"
                  role="tablist"
                  aria-label="Interactive match panel"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={desktopRailTab === 'predict'}
                    onClick={() => setDesktopRailTab('predict')}
                    className={`flex-1 min-h-[38px] px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      desktopRailTab === 'predict'
                        ? 'bg-white text-[#0F1A14] shadow-xs border border-[#E2E5E2]'
                        : 'text-[#5B6862] hover:text-[#0F1A14]'
                    }`}
                  >
                    Predict & Rank
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={desktopRailTab === 'chat'}
                    onClick={() => setDesktopRailTab('chat')}
                    className={`flex-1 min-h-[38px] px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      desktopRailTab === 'chat'
                        ? 'bg-white text-[#0F1A14] shadow-xs border border-[#E2E5E2]'
                        : 'text-[#5B6862] hover:text-[#0F1A14]'
                    }`}
                  >
                    Fan Chat
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={desktopRailTab === 'ask'}
                    onClick={() => setDesktopRailTab('ask')}
                    className={`flex-1 min-h-[38px] px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      desktopRailTab === 'ask'
                        ? 'bg-white text-[#0F1A14] shadow-xs border border-[#E2E5E2]'
                        : 'text-[#5B6862] hover:text-[#0F1A14]'
                    }`}
                  >
                    Ask the Match
                  </button>
                </div>

                <div className="p-4">
                  {desktopRailTab === 'predict' && (
                    <PredictionsPanel
                      matchId={selectedMatchId}
                      scorecard={stream.scorecard}
                      leaderboard={stream.leaderboard}
                      user={user}
                      token={token}
                      onRequireAuth={() => setAuthModalOpen(true)}
                    />
                  )}
                  {desktopRailTab === 'chat' && (
                    <ChatPanel
                      matchId={selectedMatchId}
                      messages={stream.chatMessages}
                      user={user}
                      token={token}
                      onRequireAuth={() => setAuthModalOpen(true)}
                      onMessageSent={stream.appendChatMessageOptimisticSafe}
                    />
                  )}
                  {desktopRailTab === 'ask' && <AskPanel matchId={selectedMatchId} />}
                </div>
              </div>
            </div>

            {/* Mobile single active panel view */}
            <div className="md:hidden">
              {(mobileTab === 'live' || mobileTab === 'scorecard') && (
                <LiveFeedPanel
                  balls={stream.balls}
                  scorecard={stream.scorecard}
                  summaries={stream.summaries}
                  viewMode={mobileTab === 'scorecard' ? 'scorecard' : 'commentary'}
                  onViewModeChange={(m) => setMobileTab(m === 'scorecard' ? 'scorecard' : 'live')}
                  replayedCount={stream.replayedCount}
                />
              )}
              {mobileTab === 'predict' && (
                <div className="bg-white rounded-2xl border border-[#E2E5E2] p-4">
                  <PredictionsPanel
                    matchId={selectedMatchId}
                    scorecard={stream.scorecard}
                    leaderboard={stream.leaderboard}
                    user={user}
                    token={token}
                    onRequireAuth={() => setAuthModalOpen(true)}
                  />
                </div>
              )}
              {mobileTab === 'chat' && (
                <div className="bg-white rounded-2xl border border-[#E2E5E2] p-4">
                  <ChatPanel
                    matchId={selectedMatchId}
                    messages={stream.chatMessages}
                    user={user}
                    token={token}
                    onRequireAuth={() => setAuthModalOpen(true)}
                    onMessageSent={stream.appendChatMessageOptimisticSafe}
                  />
                </div>
              )}
              {mobileTab === 'ask' && (
                <div className="bg-white rounded-2xl border border-[#E2E5E2] p-4">
                  <AskPanel matchId={selectedMatchId} />
                </div>
              )}
            </div>
          </>
        ) : null}
      </main>

      {/* Mobile fixed bottom navigation bar (compact h-14 to keep combined sticky height <= 15% of viewport) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E2E5E2] pb-safe"
      >
        <div className="grid grid-cols-5 h-14">
          {(
            [
              { id: 'live', label: 'Live', icon: Activity },
              { id: 'scorecard', label: 'Score', icon: ClipboardList },
              { id: 'predict', label: 'Predict', icon: Target },
              { id: 'chat', label: 'Chat', icon: MessageSquare },
              { id: 'ask', label: 'Ask', icon: Mic },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMobileTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                  active ? 'text-[#0F6A3E]' : 'text-[#5B6862]'
                }`}
              >
                <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Offline banner */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-16 md:bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-lg bg-[#92400E] px-3 py-1.5 text-xs font-medium text-white shadow-md"
        >
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          Offline — showing cached scorecard
        </div>
      )}

      {/* Auth Modal */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(newToken, newUser) => {
          setToken(newToken);
          setUser(newUser);
        }}
      />

      {/* iOS Add to Home Screen guide */}
      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 border border-[#E2E5E2] shadow-xl">
            <h3 className="text-base font-semibold text-[#0F1A14]">Install Krikbuzz Live</h3>
            <p className="mt-2 text-sm text-[#3C4B43]">
              1. Tap the <strong>Share</strong> button in Safari.
              <br />
              2. Scroll down and select <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full h-11 rounded-xl bg-[#0F6A3E] text-white text-sm font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
