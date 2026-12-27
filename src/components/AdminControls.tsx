import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { ApiError, api } from '../lib/api';

interface AdminControlsProps {
  matchId: string;
  token: string;
}

const ACTIONS: Array<{
  action: 'ball' | 'dot' | 'boundary' | 'six' | 'wicket' | 'wide';
  label: string;
  style: string;
}> = [
  { action: 'ball', label: 'Random ball', style: 'bg-[#0F1A14] text-white hover:bg-[#1E2E25]' },
  { action: 'dot', label: 'Dot', style: 'bg-[#F1F3F1] text-[#0F1A14] hover:bg-[#E4E8E5]' },
  { action: 'boundary', label: 'Four', style: 'bg-[#0F6A3E] text-white hover:bg-[#0B5330]' },
  { action: 'six', label: 'Six', style: 'bg-[#B45309] text-white hover:bg-[#92400E]' },
  { action: 'wicket', label: 'Wicket', style: 'bg-[#C81E1E] text-white hover:bg-[#991B1B]' },
  { action: 'wide', label: 'Wide', style: 'bg-amber-100 text-amber-900 hover:bg-amber-200' },
];

export const AdminControls: React.FC<AdminControlsProps> = ({ matchId, token }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const trigger = async (
    action: 'ball' | 'dot' | 'boundary' | 'six' | 'wicket' | 'wide' | 'reset'
  ) => {
    setBusy(action);
    setErr(null);
    try {
      await api.simulate(matchId, action, token);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Simulation failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#E2E5E2] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="text-xs font-semibold text-[#0F1A14]">
        Admin match control
        {err && <span className="ml-2 font-normal text-[#C81E1E]">{err}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {ACTIONS.map((a) => (
          <button
            key={a.action}
            type="button"
            disabled={busy !== null}
            onClick={() => void trigger(a.action)}
            className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${a.style}`}
          >
            {busy === a.action ? '…' : a.label}
          </button>
        ))}
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void trigger('reset')}
          className="min-h-[36px] px-3 inline-flex items-center gap-1 text-xs font-semibold rounded-lg border border-[#D4DAD6] bg-white text-[#24322A] hover:bg-[#F4F6F4] cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          New match
        </button>
      </div>
    </div>
  );
};
