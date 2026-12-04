'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';

// Dashboard strip of occasions in the next 30 days (the phone shows this as a
// scrolling ticker; a static row reads better on a wide screen).
interface Occasion { id: string; title: string; isSelf: boolean; personName: string | null; icon: string; daysUntil: number; isToday: boolean }

export default function OccasionsStrip() {
  const { getToken } = useAuth();
  const { data } = useQuery<Occasion[]>({
    queryKey: ['events'],
    queryFn: async () => apiFetch('/events', (await getToken())!),
    staleTime: 5 * 60 * 1000,
  });
  const soon = (data ?? []).filter(e => e.daysUntil <= 30).slice(0, 6);
  if (soon.length === 0) return null;
  return (
    <Link href="/calendar" className="flex flex-wrap gap-2" aria-label="Upcoming occasions">
      {soon.map(e => (
        <span
          key={e.id}
          className={`rounded-full px-3 py-1.5 text-sm border ${e.isToday ? 'border-violet-400 bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-200 font-semibold' : 'border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300 bg-white/70 dark:bg-white/5'}`}
        >
          {e.icon} {e.isToday ? `Today is ${e.title}${e.isSelf ? '' : e.personName ? ` (${e.personName})` : ''}!` : `${e.daysUntil}d to ${e.title}`}
        </span>
      ))}
    </Link>
  );
}
