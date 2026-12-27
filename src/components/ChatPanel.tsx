import React, { useEffect, useRef, useState } from 'react';
import { Send, ShieldAlert } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import type { ChatMessage, User } from '../types';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
  token: string | null;
  onRequireAuth: () => void;
  onMessageSent: (msg: ChatMessage) => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  matchId,
  messages,
  user,
  token,
  onRequireAuth,
  onMessageSent,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'moderation'; text: string } | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    if (!user || !token) {
      onRequireAuth();
      return;
    }

    setSending(true);
    setNotice(null);
    try {
      const res = await api.sendChat(matchId, trimmed, token);
      onMessageSent(res.message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        setNotice({
          kind: 'moderation',
          text: `Blocked by moderation: ${err.message}`,
        });
      } else {
        setNotice({
          kind: 'error',
          text: err instanceof ApiError ? err.message : 'Message failed to send.',
        });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col h-[460px]">
      <div className="flex items-center justify-between pb-2.5 border-b border-[#EEF0EE]">
        <h3 className="text-sm font-semibold text-[#0F1A14]">Live fan chat</h3>
        <span className="text-[11px] text-[#65736C]">AI moderated · 5 msgs / 10s</span>
      </div>

      <div className="flex-1 overflow-y-auto py-3 space-y-2.5 pr-1" aria-live="polite">
        {messages.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-[#0F1A14]">Quiet in the stands so far</p>
            <p className="mt-1 text-xs text-[#65736C]">Share your take on the over to kick off the chat.</p>
          </div>
        ) : (
          messages.map((m) => {
            const mine = user?.id === m.userId;
            return (
              <div
                key={m.id}
                className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-baseline gap-1.5 mb-0.5 text-[11px] text-[#65736C]">
                  <span className="font-medium text-[#2A3830]">
                    {m.userName}
                    {m.userRole === 'admin' ? ' (Admin)' : ''}
                  </span>
                  <span className="font-mono tabular-nums">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div
                  className={`max-w-[85%] rounded-xl px-3 py-2 text-sm leading-snug break-words ${
                    mine
                      ? 'bg-[#0F6A3E] text-white'
                      : 'bg-[#F1F3F1] text-[#0F1A14]'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {notice && (
        <div
          role="alert"
          className={`mb-2 px-3 py-2 rounded-lg text-xs flex items-start gap-2 ${
            notice.kind === 'moderation'
              ? 'bg-red-50 text-[#991B1B] border border-red-200'
              : 'bg-amber-50 text-amber-900 border border-amber-200'
          }`}
        >
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{notice.text}</span>
        </div>
      )}

      <form onSubmit={handleSend} className="pt-2 border-t border-[#EEF0EE] flex items-center gap-2">
        <label htmlFor="fan-chat-input" className="sr-only">
          Chat message
        </label>
        <input
          id="fan-chat-input"
          type="text"
          value={text}
          maxLength={320}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Talk cricket with the crowd…' : 'Sign in to join chat…'}
          className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-[#D4DAD6] bg-white text-sm text-[#0F1A14] placeholder:text-[#7D8A84] focus:outline-none focus:border-[#0F6A3E]"
        />
        <button
          type="submit"
          disabled={sending || (Boolean(user) && text.trim().length === 0)}
          aria-label="Send chat message"
          className="min-h-[44px] min-w-[44px] px-3.5 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F6A3E] text-white text-xs font-semibold hover:bg-[#0B5330] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">{sending ? 'Sending' : 'Send'}</span>
        </button>
      </form>
    </div>
  );
};
