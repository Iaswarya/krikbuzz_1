import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import type { User } from '../types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: User) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'admin'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adminStatus, setAdminStatus] = useState<{
    adminConfigured: boolean;
    requiresEnvPasscode: boolean;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    void api
      .getAuthStatus()
      .then((s) => setAdminStatus(s))
      .catch(() => setAdminStatus(null));
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      let res: { token: string; user: User };
      if (mode === 'login') {
        res = await api.login(email, password);
      } else if (mode === 'signup') {
        res = await api.signup(email, password, name);
      } else {
        res = await api.claimAdmin({
          email,
          password,
          name,
          passcode: passcode || undefined,
        });
      }
      onAuthenticated(res.token, res.user);
      setPassword('');
      setPasscode('');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#E2E5E2] p-6 shadow-xl">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#EEF0EE]">
          <h2 id="auth-modal-title" className="text-lg font-semibold text-[#0F1A14]">
            {mode === 'login'
              ? 'Sign in to Krikbuzz Live'
              : mode === 'signup'
                ? 'Create fan account'
                : 'Setup admin account'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#5B6862] hover:bg-[#F1F3F1] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex gap-1 p-1 bg-[#F1F3F1] rounded-lg" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'login' ? 'bg-white text-[#0F1A14] shadow-xs' : 'text-[#5B6862]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`flex-1 min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'signup' ? 'bg-white text-[#0F1A14] shadow-xs' : 'text-[#5B6862]'
            }`}
          >
            Sign up
          </button>
          {(!adminStatus?.adminConfigured || adminStatus?.requiresEnvPasscode) && (
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'admin'}
              onClick={() => {
                setMode('admin');
                setError(null);
              }}
              className={`flex-1 min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'admin' ? 'bg-white text-[#0F1A14] shadow-xs' : 'text-[#5B6862]'
              }`}
            >
              Admin setup
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {mode !== 'login' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-[#3C4B43] mb-1">
                Display name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full h-11 px-3 rounded-xl border border-[#D4DAD6] text-sm text-[#0F1A14] focus:outline-none focus:border-[#0F6A3E]"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#3C4B43] mb-1">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="w-full h-11 px-3 rounded-xl border border-[#D4DAD6] text-sm text-[#0F1A14] focus:outline-none focus:border-[#0F6A3E]"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#3C4B43] mb-1">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === 'admin' ? 8 : 6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'admin' ? 'Min 8 characters' : 'Min 6 characters'}
              className="w-full h-11 px-3 rounded-xl border border-[#D4DAD6] text-sm text-[#0F1A14] focus:outline-none focus:border-[#0F6A3E]"
            />
          </div>

          {mode === 'admin' && adminStatus?.requiresEnvPasscode && (
            <div>
              <label htmlFor="auth-passcode" className="block text-xs font-medium text-[#3C4B43] mb-1">
                Admin passcode
              </label>
              <input
                id="auth-passcode"
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter admin passcode"
                className="w-full h-11 px-3 rounded-xl border border-[#D4DAD6] text-sm text-[#0F1A14] focus:outline-none focus:border-[#0F6A3E]"
              />
            </div>
          )}

          {mode === 'admin' && !adminStatus?.requiresEnvPasscode && (
            <p className="text-xs text-[#5B6862]">
              One-time setup to claim match control permissions for simulating deliveries.
            </p>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-[#C81E1E]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-xl bg-[#0F6A3E] text-white text-sm font-semibold hover:bg-[#0B5330] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {submitting
              ? 'Please wait…'
              : mode === 'login'
                ? 'Sign in'
                : mode === 'signup'
                  ? 'Create account'
                  : 'Create admin account'}
          </button>
        </form>
      </div>
    </div>
  );
};
