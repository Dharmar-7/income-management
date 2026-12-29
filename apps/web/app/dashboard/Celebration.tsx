'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { todayISO } from '@/components/ui';

// On the user's own birthday / anniversary: a confetti burst and a wish card,
// once per day per browser (same idea and key as the phone's Celebration).
// Pure CSS animation — no extra libraries.

interface Occasion { id: string; title: string; type: string; isSelf: boolean; isToday: boolean; turning: number }

export const CELEBRATED_KEY = 'velora-celebrated';
const COLORS = ['#f43f5e', '#6366f1', '#22c55e', '#eab308', '#ec4899', '#06b6d4', '#f97316'];
const PIECES = 30;

function celebratedToday() {
  try {
    return typeof window !== 'undefined' && localStorage.getItem(CELEBRATED_KEY) === todayISO();
  } catch {
    return false;
  }
}

export default function Celebration({ firstName }: { firstName: string | null }) {
  const { getToken } = useAuth();
  const { data } = useQuery<Occasion[]>({
    queryKey: ['events'],
    queryFn: async () => apiFetch('/events', (await getToken())!),
    staleTime: 5 * 60 * 1000,
  });
  // Read once per mount: if we already celebrated today, stay quiet.
  const [already] = useState(celebratedToday);
  const [closed, setClosed] = useState(false);

  const occasion = (data ?? []).find(e => e.isSelf && e.isToday);
  const show = !!occasion && !already && !closed;

  useEffect(() => {
    if (!show) return;
    try { localStorage.setItem(CELEBRATED_KEY, todayISO()); } catch { /* storage blocked */ }
  }, [show]);

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setClosed(true); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [show]);

  if (!show || !occasion) return null;

  const isBirthday = occasion.type === 'BIRTHDAY';
  const headline = isBirthday ? `Happy Birthday, ${firstName ?? 'you'}! 🎂` : `Happy ${occasion.title}! 🎉`;
  const sub = isBirthday && occasion.turning > 0 ? `Here’s to turning ${occasion.turning} 🥳` : 'Wishing you a wonderful day';

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-6 bg-slate-900/55 overflow-hidden" onClick={() => setClosed(true)}>
      <style>{`
        @keyframes velora-confetti-fall {
          0% { transform: translate3d(0, -40px, 0) rotate(0deg); opacity: 1; }
          50% { transform: translate3d(var(--drift), 50vh, 0) rotate(360deg); opacity: 1; }
          85% { opacity: 1; }
          100% { transform: translate3d(0, 95vh, 0) rotate(720deg); opacity: 0; }
        }
        .velora-confetti { position: absolute; top: 0; width: 8px; height: 14px; border-radius: 2px;
          animation: velora-confetti-fall 3s ease-out forwards; pointer-events: none; }
        @media (prefers-reduced-motion: reduce) { .velora-confetti { display: none; } }
      `}</style>
      <div aria-hidden className="absolute inset-0 pointer-events-none">
        {Array.from({ length: PIECES }, (_, i) => (
          <span
            key={i}
            className="velora-confetti"
            style={{
              left: `${(i * 53) % 100}%`,
              backgroundColor: COLORS[i % COLORS.length],
              animationDelay: `${(i % 6) * 0.12}s`,
              ['--drift' as string]: `${i % 2 ? 40 : -40}px`,
            }}
          />
        ))}
      </div>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Celebration"
        className="relative bg-white dark:bg-gray-800 rounded-3xl shadow-2xl border border-gray-100 dark:border-white/10 p-8 w-full max-w-sm text-center"
        onClick={e => e.stopPropagation()}
      >
        <div className="text-5xl mb-3">🎊</div>
        <h2 className="text-2xl font-extrabold text-gray-900 dark:text-white">{headline}</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-2 mb-6">{sub}</p>
        <button
          onClick={() => setClosed(true)}
          className="rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-7 py-3 text-sm font-bold text-white hover:opacity-90"
        >
          Thank you 🎉
        </button>
      </div>
    </div>
  );
}
