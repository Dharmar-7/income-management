'use client';

import { ReactNode, useEffect, useState } from 'react';

// Shared bits for the web feature pages (Settlements, Loans, Recurring, …),
// so each page doesn't redefine its own modal, confirm dialog and formatters.

export function formatINR(n: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
}

export function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

// Today's date in the user's own timezone (toISOString() is UTC, which is
// still "yesterday" in India until 05:30).
export function todayISO(now = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

// Whole calendar days from today to the date `iso` falls on (local time).
export function daysFromToday(iso: string, now = new Date()) {
  const d = new Date(iso);
  const a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((a - b) / 86400000);
}

// "In 3d" / "Due today" / "Overdue 2d"
export function dueLabel(iso: string, today = 'Due today', now = new Date()) {
  const diff = daysFromToday(iso, now);
  if (diff === 0) return today;
  if (diff === 1) return 'Due tomorrow';
  if (diff < 0) return `Overdue ${Math.abs(diff)}d`;
  return `In ${diff}d`;
}

export const inputCls =
  'w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-violet-400 disabled:opacity-60';
export const labelCls = 'block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5';
export const primaryBtn =
  'rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50';
export const ghostBtn =
  'rounded-xl border border-gray-200 dark:border-gray-600 px-4 py-2.5 text-sm font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700';
export const cardCls =
  'bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-white/10 shadow-sm';

// Centered modal; closes on backdrop click and Escape.
// Open modals, oldest first. Escape closes only the top one, so a picker
// opened over a form doesn't take the half-filled form down with it.
const modalStack: symbol[] = [];

export function Modal({ title, subtitle, onClose, children, wide }: {
  title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  const [id] = useState(() => Symbol('modal'));
  useEffect(() => {
    modalStack.push(id);
    return () => { const i = modalStack.lastIndexOf(id); if (i >= 0) modalStack.splice(i, 1); };
  }, [id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && modalStack[modalStack.length - 1] === id) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, id]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full ${wide ? 'max-w-lg' : 'max-w-md'} max-h-[90vh] overflow-y-auto p-6 space-y-4`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">{title}</h2>
            {subtitle && <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-xl">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export interface ConfirmData {
  title: string;
  message: string;
  icon?: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm?: () => void | Promise<void>;
}

// Confirmation (or plain info, when there's no onConfirm) dialog.
export function ConfirmDialog({ data, onClose }: { data: ConfirmData; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    try { await data.onConfirm?.(); } finally { setBusy(false); onClose(); }
  }
  return (
    <Modal title={`${data.icon ? data.icon + ' ' : ''}${data.title}`} onClose={onClose}>
      <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{data.message}</p>
      <div className="flex gap-3 pt-1">
        {data.onConfirm ? (
          <>
            <button onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
            <button
              onClick={confirm}
              disabled={busy}
              className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 ${data.destructive ? 'bg-rose-500 hover:bg-rose-600' : 'bg-gradient-to-r from-violet-600 to-indigo-600 hover:opacity-90'}`}
            >
              {busy ? 'Working…' : data.confirmLabel ?? 'Confirm'}
            </button>
          </>
        ) : (
          <button onClick={onClose} className={`flex-1 ${primaryBtn}`}>OK</button>
        )}
      </div>
    </Modal>
  );
}

// After 4 s of saving, explain the wait (the free server sleeps when idle).
export function SlowSaveHint() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 4000);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <p className="text-xs text-gray-500 dark:text-gray-400 text-center">
      Waking up the server… the first save after a while can take up to a minute.
    </p>
  );
}

// Pill-style option chips (the app uses chips instead of dropdowns).
export function Chips<T extends string>({ options, value, onChange, disabled }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={`px-3 py-1.5 rounded-full text-sm border transition-colors disabled:opacity-60 ${
            value === o.value
              ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
              : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Page wrapper used by the feature pages.
export function PageHeader({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{title}</h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}
