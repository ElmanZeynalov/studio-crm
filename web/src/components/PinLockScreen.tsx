'use client';

import { useState } from 'react';
import { Lock, Sparkles } from 'lucide-react';

export function PinLockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submitPin = async (value: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: value }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error || 'PIN yanlışdır');
        setPin('');
        return;
      }
      onUnlocked();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-6 bg-[#FAF8F5]">
      <div className="w-full max-w-sm bg-white rounded-[28px] p-7 border border-[#E8E2D9] shadow-sm text-center">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#1E2925] text-[#E8C7A1] flex items-center justify-center mb-4">
          <Sparkles className="w-7 h-7" />
        </div>
        <h1 className="text-xl font-bold text-[#17201C]">Lazer Studio</h1>
        <p className="text-sm text-[#646E68] mt-1">Davam etmək üçün PIN kodu daxil edin</p>

        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submitPin(pin);
          }}
        >
          <div className="relative">
            <Lock className="w-4 h-4 text-[#646E68] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              required
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="PIN kod"
              className="w-full pl-11 pr-4 py-3 rounded-2xl border border-[#E8E2D9] bg-[#FAF8F5] text-center text-lg font-mono tracking-widest focus:outline-none focus:border-[#1E2925]"
            />
          </div>

          {error && <p className="text-sm text-rose-600 font-medium">{error}</p>}

          <button
            type="submit"
            disabled={loading || !pin}
            className="w-full py-3.5 rounded-2xl bg-[#1E2925] text-white font-semibold text-sm disabled:opacity-50 active:scale-[0.98] transition"
          >
            {loading ? 'Yoxlanılır...' : 'Daxil ol'}
          </button>
        </form>
      </div>
    </div>
  );
}
