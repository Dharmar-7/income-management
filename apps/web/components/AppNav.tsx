'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { UserButton } from '@clerk/nextjs';
import VeloraLogo from '@/components/VeloraLogo';
import { useTheme } from '@/context/ThemeContext';
import { useEmergencyMode } from '@/lib/safetyNet';
import { useJobFinder } from '@/lib/explore';

// Top navigation. The app now has more pages than fit in one row, so related
// pages sit in dropdown groups (like the phone's More menu sections).

type NavLink = { href: string; label: string; icon?: string; hint?: string; emergencyOnly?: boolean; jobsOnly?: boolean };
type NavEntry = NavLink | { label: string; items: NavLink[] };

const NAV: NavEntry[] = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/transactions', label: 'Transactions' },
  {
    label: 'Money',
    items: [
      { href: '/budgets', label: 'Budgets', icon: '🎯', hint: 'Monthly limits by category' },
      { href: '/savings', label: 'Savings', icon: '📈', hint: 'Investments and platforms' },
      { href: '/settlements', label: 'Settlements', icon: '🔄', hint: 'Money lent to or borrowed from people' },
      { href: '/loans', label: 'Loans & EMIs', icon: '🏦', hint: 'What’s left and the next due date' },
      { href: '/recurring', label: 'Recurring', icon: '📅', hint: 'Bills, subscriptions, salary' },
    ],
  },
  {
    label: 'Plan',
    items: [
      { href: '/brain', label: 'Velora Brain', icon: '🧠', hint: 'Ask about your money, insights, planners, tax' },
      { href: '/coach', label: 'Investment Coach', icon: '🧭', hint: 'Are you ready to invest, and how' },
      { href: '/stock-check', label: 'Stock Check', icon: '📈', hint: 'Read a stock’s fundamentals (educational)' },
      // Opt-in, like the phone: listed only while Emergency Mode is on (Settings).
      { href: '/safety-net', label: 'Safety Net', icon: '🛟', hint: 'How long you could last if income stopped', emergencyOnly: true },
    ],
  },
  {
    label: 'Life',
    items: [
      { href: '/habits', label: 'Habits', icon: '🔥', hint: 'Daily habits, streaks and the weekly board' },
      { href: '/calendar', label: 'Calendar', icon: '📅', hint: 'Occasions, bills, EMIs and reminders' },
      { href: '/documents', label: 'Documents', icon: '🗂️', hint: 'Your private file vault' },
      { href: '/notes', label: 'Notes', icon: '📝', hint: 'Quick notes' },
      { href: '/learn', label: 'LeetCode Journey', icon: '🧩', hint: 'Solved problems and patterns, animated' },
    ],
  },
  {
    label: 'Explore',
    items: [
      { href: '/news', label: 'News', icon: '📰', hint: 'Markets, tech and science headlines' },
      // Opt-in, like the phone: listed only while Job Finder is on (Settings).
      { href: '/jobs', label: 'Jobs', icon: '💼', hint: 'Remote and on-site jobs worldwide', jobsOnly: true },
      { href: '/ats', label: 'ATS Check', icon: '🎯', hint: 'Score your resume against a job', jobsOnly: true },
      { href: '/saved', label: 'Saved', icon: '🔖', hint: 'Saved jobs and articles' },
      { href: '/watchlist', label: 'Watchlist', icon: '👀', hint: 'Companies and topics you follow' },
    ],
  },
  { href: '/reports', label: 'Reports' },
  {
    label: 'More',
    items: [
      { href: '/import', label: 'Import', icon: '📥', hint: 'Bank statements (PDF or photo) and Google Pay' },
      { href: '/alerts', label: 'Alerts', icon: '🔔', hint: 'What Velora notifies your phone about' },
      { href: '/guide', label: 'Guide', icon: '📖', hint: 'What’s new and what everything does' },
      { href: '/settings', label: 'Settings', icon: '⚙️' },
    ],
  },
];

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + '/');

const pill = (active: boolean) =>
  `px-3 py-1.5 rounded-full text-sm transition-all whitespace-nowrap ${
    active
      ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-medium shadow-md shadow-indigo-200 dark:shadow-indigo-900/50'
      : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-white/10'
  }`;

function NavGroup({ label, items, pathname }: { label: string; items: NavLink[]; pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = items.some(i => isActive(pathname, i.href));
  const current = items.find(i => isActive(pathname, i.href));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(o => !o)} className={pill(active)} aria-haspopup="menu" aria-expanded={open}>
        {current ? current.label : label} <span className="text-[10px] opacity-70">▾</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute left-0 top-full mt-2 w-72 rounded-2xl border border-gray-100 dark:border-white/10 bg-white dark:bg-gray-900 shadow-xl p-2 z-50"
          style={{ animation: 'dropdownIn 0.15s ease-out' }}
        >
          <p className="px-3 pt-1 pb-2 text-[11px] font-bold tracking-wider text-gray-400 uppercase">{label}</p>
          {items.map(i => (
            <Link
              key={i.href}
              href={i.href}
              role="menuitem"
              onClick={() => setOpen(false)}
              className={`flex items-start gap-3 rounded-xl px-3 py-2 hover:bg-gray-50 dark:hover:bg-white/5 ${isActive(pathname, i.href) ? 'bg-indigo-50 dark:bg-indigo-500/10' : ''}`}
            >
              <span className="text-lg leading-6">{i.icon}</span>
              <span>
                <span className="block text-sm font-semibold text-gray-900 dark:text-white">{i.label}</span>
                {i.hint && <span className="block text-xs text-gray-500 dark:text-gray-400">{i.hint}</span>}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AppNav() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const { enabled: emergency } = useEmergencyMode();
  const { enabled: jobs } = useJobFinder();
  const visible = (items: NavLink[]) =>
    items.filter(i => isActive(pathname, i.href) || ((!i.emergencyOnly || emergency) && (!i.jobsOnly || jobs)));

  return (
    <nav className="bg-white/90 dark:bg-gray-950/90 backdrop-blur-md border-b border-gray-200/60 dark:border-white/8 px-6 py-3 flex items-center justify-between gap-4 sticky top-0 z-50">
      <Link href="/dashboard" className="mr-4 shrink-0">
        <VeloraLogo size={28} wordmarkSize="md" />
      </Link>

      <div className="flex items-center gap-1 flex-1 flex-wrap">
        {NAV.map(entry =>
          'items' in entry ? (
            <NavGroup key={entry.label} label={entry.label} items={visible(entry.items)} pathname={pathname} />
          ) : (
            <Link key={entry.href} href={entry.href} className={pill(isActive(pathname, entry.href))}>
              {entry.label}
            </Link>
          ),
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <button
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="w-8 h-8 rounded-full flex items-center justify-center text-lg transition-colors hover:bg-gray-100 dark:hover:bg-white/10"
        >
          {theme === 'dark' ? '☀️' : '🌙'}
        </button>
        <UserButton />
      </div>
    </nav>
  );
}
