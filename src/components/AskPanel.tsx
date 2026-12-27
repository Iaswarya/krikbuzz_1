import React, { useRef, useState } from 'react';
import { Mic, MicOff, Send, Volume2 } from 'lucide-react';
import { ApiError, api } from '../lib/api';

interface AskPanelProps {
  matchId: string;
}

interface QaItem {
  id: string;
  question: string;
  answer: string;
  refused: boolean;
  meta: string;
}

interface SpeechRecognitionEventLike {
  results: {
    [idx: number]: {
      [alt: number]: {
        transcript: string;
      };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who has the best bowling figures?',
  'How many runs in the last over?',
  'What is the weather at the stadium?',
];

export const AskPanel: React.FC<AskPanelProps> = ({ matchId }) => {
  const [question, setQuestion] = useState('');
  const [items, setItems] = useState<QaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [speakAnswers, setSpeakAnswers] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const submitQuestion = async (raw: string) => {
    const q = raw.trim();
    if (!q || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await api.askMatch(matchId, q);
      setItems((prev) => [
        {
          id: `${Date.now()}`,
          question: q,
          answer: res.answer,
          refused: res.refused,
          meta: `${res.dataPoints.score} · ${res.dataPoints.overs} ov · #${res.dataPoints.latestSeq}`,
        },
        ...prev,
      ]);
      setQuestion('');

      if (speakAnswers && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(res.answer);
          utter.rate = 1.02;
          window.speechSynthesis.speak(utter);
        } catch {
          // Ignore synthesis errors
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach AI Q&A.');
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setError('Voice input is not supported in this browser. Type your question instead.');
      return;
    }

    setError(null);
    const rec = new Rec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;

    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
      if (transcript) {
        setQuestion(transcript);
        void submitQuestion(transcript);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setError('Could not capture voice audio. Check microphone permissions.');
    };
    rec.onend = () => {
      setListening(false);
    };

    try {
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="flex flex-col h-[460px]">
      <div className="flex items-center justify-between pb-2.5 border-b border-[#EEF0EE]">
        <div>
          <h3 className="text-sm font-semibold text-[#0F1A14]">Ask the match</h3>
          <p className="text-[11px] text-[#65736C]">Grounded strictly in stored live match data</p>
        </div>
        <button
          type="button"
          onClick={() => setSpeakAnswers((v) => !v)}
          aria-pressed={speakAnswers}
          title="Read answers aloud"
          className={`min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
            speakAnswers
              ? 'bg-[#0F6A3E] text-white'
              : 'bg-[#F1F3F1] text-[#4B5852] hover:text-[#0F1A14]'
          }`}
        >
          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
          Voice out
        </button>
      </div>

      <div className="flex-1 overflow-y-auto py-3 space-y-3 pr-1">
        {items.length === 0 ? (
          <div className="space-y-3 py-4">
            <p className="text-xs text-[#5B6862]">
              Ask anything about runs, wickets, partnerships, overs, or economy. Questions outside the match data are honestly declined.
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void submitQuestion(s)}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F1F3F1] text-xs font-medium text-[#1A261F] hover:bg-[#E4EAE6] transition-colors cursor-pointer text-left"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-[#E6EAE7] bg-[#FAFBF9] p-3 space-y-1.5"
            >
              <div className="text-xs font-semibold text-[#0F1A14]">{item.question}</div>
              <p
                className={`text-sm leading-relaxed ${
                  item.refused ? 'text-[#7C4A03]' : 'text-[#24322A]'
                }`}
              >
                {item.answer}
              </p>
              <div className="text-[11px] font-mono tabular-nums text-[#65736C]">
                {item.refused ? 'Out of scope · ' : 'Grounded · '}
                {item.meta}
              </div>
            </div>
          ))
        )}
        {loading && (
          <div className="rounded-xl border border-[#E6EAE7] bg-[#F4F8F5] p-3 text-xs text-[#3C4B43]">
            Checking live scorecard data…
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="mb-2 text-xs text-[#C81E1E] font-medium">
          {error}
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="pt-2 border-t border-[#EEF0EE] flex items-center gap-2"
      >
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          maxLength={300}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Who is the top scorer?"
          className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-[#D4DAD6] bg-white text-sm text-[#0F1A14] placeholder:text-[#7D8A84] focus:outline-none focus:border-[#0F6A3E]"
        />
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
          title={listening ? 'Stop listening' : 'Ask by voice'}
          className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer shrink-0 ${
            listening
              ? 'bg-[#C81E1E] text-white border-[#B91C1C]'
              : 'bg-white text-[#24322A] border-[#D4DAD6] hover:border-[#0F6A3E]'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
        </button>
        <button
          type="submit"
          disabled={loading || question.trim().length < 2}
          aria-label="Submit question"
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-[#0F6A3E] text-white hover:bg-[#0B5330] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
};
