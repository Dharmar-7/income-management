'use client';

import { useSyncExternalStore } from 'react';
import { useDashboard } from '@/lib/useDashboard';

const MONTHS = [
  '', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// Greet by time of day, like the phone's Home.
export function greetingFor(hour: number): string {
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 21) return 'Good evening';
  return 'Good night';
}

const noSubscribe = () => () => {};

export default function DashboardGreeting({ firstName }: { firstName: string | null }) {
  // The hour is the browser's (the server's clock/timezone would be wrong), so
  // the server render shows a neutral "Welcome back" until hydration.
  const hour = useSyncExternalStore(noSubscribe, () => new Date().getHours(), () => null);
  const { data } = useDashboard();
  const s = data?.summary;
  const greeting = hour === null ? 'Welcome back' : greetingFor(hour);

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
        {greeting}, {firstName ?? 'there'} 👋
      </h2>
      <p className="text-gray-500 dark:text-gray-400 mt-1">
        {s ? `${MONTHS[s.month]} ${s.year} summary` : 'Here’s your financial summary for this month.'}
      </p>
    </div>
  );
}
