'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { UserButton } from '@clerk/nextjs';
import VeloraLogo from '@/components/VeloraLogo';
import { useTheme, type ThemeMode } from '@/context/ThemeContext';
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
      { href: '/fund-check', label: 'Fund Check', icon: '🧺', hint: 'Mutual funds & ETFs: returns, costs, overlap' },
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
      // Settings lives behind the ⚙️ gear in the top-right corner (SettingsMenu).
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
  // Groups near the right edge open leftwards so the panel never spills off-screen.
  const [alignRight, setAlignRight] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const toggle = () => {
    if (!open && ref.current && typeof window !== 'undefined') {
      setAlignRight(ref.current.getBoundingClientRect().left + 288 + 8 > window.innerWidth);
    }
    setOpen(o => !o);
  };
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
      <button type="button" onClick={toggle} className={pill(active)} aria-haspopup="menu" aria-expanded={open}>
        {current ? current.label : label} <span className="text-[10px] opacity-70">▾</span>
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute ${alignRight ? 'right-0' : 'left-0'} top-full mt-2 w-72 max-w-[calc(100vw-1rem)] rounded-2xl border border-gray-100 dark:border-white/10 bg-white dark:bg-gray-900 shadow-xl p-2 z-50`}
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

const THEME_OPTIONS: { mode: ThemeMode; label: string; icon: string }[] = [
  { mode: 'light', label: 'Light', icon: '☀️' },
  { mode: 'dark', label: 'Dark', icon: '🌙' },
  { mode: 'system', label: 'System', icon: '💻' },
];

// Top-right ⚙️ gear: quick Light / Dark / System switch plus a link to Settings.
function SettingsMenu({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { mode, setMode } = useTheme();
  const onSettings = isActive(pathname, '/settings');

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
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-label="Settings"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Settings"
        className={`w-9 h-9 rounded-full flex items-center justify-center text-lg transition-all hover:bg-gray-100 dark:hover:bg-white/10 ${
          onSettings || open ? 'bg-indigo-50 dark:bg-indigo-500/15 ring-1 ring-indigo-200 dark:ring-indigo-500/30' : ''
        }`}
      >
        <span aria-hidden className={`inline-block transition-transform duration-300 ${open ? 'rotate-90' : ''}`}>⚙️</span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Settings"
          className="absolute right-0 top-full mt-2 w-64 rounded-2xl border border-gray-100 dark:border-white/10 bg-white dark:bg-gray-900 shadow-xl p-3 z-50"
          style={{ animation: 'dropdownIn 0.15s ease-out' }}
        >
          <p id="appearance-label" className="px-1 pb-2 text-[11px] font-bold tracking-wider text-gray-400 uppercase">Appearance</p>
          <div role="group" aria-labelledby="appearance-label" className="grid grid-cols-3 gap-1 rounded-xl bg-gray-100 dark:bg-white/5 p-1">
            {THEME_OPTIONS.map(o => {
              const on = mode === o.mode;
              return (
                <button
                  key={o.mode}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setMode(o.mode)}
                  className={`flex flex-col items-center gap-0.5 rounded-lg py-2 text-xs font-medium transition-all ${
                    on
                      ? 'bg-white dark:bg-gray-800 text-indigo-600 dark:text-indigo-300 shadow-sm'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100'
                  }`}
                >
                  <span aria-hidden className="text-base">{o.icon}</span>
                  {o.label}
                </button>
              );
            })}
          </div>
          <div className="my-3 border-t border-gray-100 dark:border-white/10" />
          <Link
            href="/settings"
            role="menuitem"
            onClick={() => setOpen(false)}
            className={`flex items-center gap-3 rounded-xl px-2 py-2 text-sm font-semibold text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-white/5 ${
              onSettings ? 'bg-indigo-50 dark:bg-indigo-500/10' : ''
            }`}
          >
            <span aria-hidden className="text-lg">⚙️</span>
            <span className="flex-1">All settings</span>
            <span aria-hidden className="text-gray-400">›</span>
          </Link>
        </div>
      )}
    </div>
  );
}

// Small screens (below lg): the pills don't fit in one row, so they live in a
// ☰ menu panel that drops down under the bar. Escape / outside click closes it.
function MobileMenu({ entries, pathname }: { entries: NavEntry[]; pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>('a')?.focus();
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const link = (i: NavLink) => (
    <Link
      key={i.href}
      href={i.href}
      onClick={() => setOpen(false)}
      aria-current={isActive(pathname, i.href) ? 'page' : undefined}
      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-white/5 ${
        isActive(pathname, i.href) ? 'bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-200' : ''
      }`}
    >
      {i.icon && <span aria-hidden className="text-lg leading-6 w-6 text-center">{i.icon}</span>}
      <span>{i.label}</span>
    </Link>
  );

  const top = entries.filter((e): e is NavLink => !('items' in e));
  const groups = entries.filter((e): e is { label: string; items: NavLink[] } => 'items' in e);

  return (
    <div ref={ref} className="lg:hidden">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
        aria-controls="mobile-nav-panel"
        className="w-10 h-10 rounded-full flex items-center justify-center text-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/10"
      >
        <span aria-hidden>{open ? '✕' : '☰'}</span>
      </button>
      {open && (
        <div
          ref={panelRef}
          id="mobile-nav-panel"
          role="region"
          aria-label="Main menu"
          className="fixed inset-x-0 top-[var(--nav-h)] bottom-0 overflow-y-auto overscroll-contain bg-white dark:bg-gray-950 border-t border-gray-200/60 dark:border-white/10 px-4 py-4 z-50"
          style={{ animation: 'dropdownIn 0.15s ease-out' }}
        >
          <div className="max-w-lg mx-auto space-y-4 pb-8">
            <div className="grid grid-cols-2 gap-1">{top.map(link)}</div>
            {groups.map(g => (
              <section key={g.label} aria-label={g.label}>
                <p className="px-3 pb-1 text-[11px] font-bold tracking-wider text-gray-400 uppercase">{g.label}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">{g.items.map(link)}</div>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function AppNav() {
  const pathname = usePathname();
  const { enabled: emergency } = useEmergencyMode();
  const { enabled: jobs } = useJobFinder();
  const visible = (items: NavLink[]) =>
    items.filter(i => isActive(pathname, i.href) || ((!i.emergencyOnly || emergency) && (!i.jobsOnly || jobs)));

  const entries: NavEntry[] = NAV.map(e => ('items' in e ? { label: e.label, items: visible(e.items) } : e));

  return (
    <nav className="bg-white/90 dark:bg-gray-950/90 backdrop-blur-md border-b border-gray-200/60 dark:border-white/8 px-4 sm:px-6 h-[var(--nav-h)] flex items-center justify-between gap-4 sticky top-0 z-50">
      <Link href="/dashboard" className="mr-4 shrink-0">
        <VeloraLogo size={28} wordmarkSize="md" />
      </Link>

      <div className="hidden lg:flex items-center gap-1 flex-1 min-w-0">
        {entries.map(entry =>
          'items' in entry ? (
            <NavGroup key={entry.label} label={entry.label} items={entry.items} pathname={pathname} />
          ) : (
            <Link
              key={entry.href}
              href={entry.href}
              className={pill(isActive(pathname, entry.href))}
              aria-current={isActive(pathname, entry.href) ? 'page' : undefined}
            >
              {entry.label}
            </Link>
          ),
        )}
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <SettingsMenu pathname={pathname} />
        <UserButton />
        <MobileMenu entries={entries} pathname={pathname} />
      </div>
    </nav>
  );
}
