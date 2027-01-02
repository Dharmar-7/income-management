'use client';

import { ReactNode, useEffect, useRef, useState, type WheelEvent } from 'react';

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

// Centered modal; closes on backdrop click, ✕ and Escape.
// - `dirty`: the form has unsaved input. Closing then asks "Discard changes?"
//   first, so a stray click outside doesn't wipe a half-filled form.
// - Focus moves into the dialog (first field), Tab stays inside it, and focus
//   goes back to whatever opened it when it closes.
// Open modals, oldest first. Escape closes only the top one, so a picker
// opened over a form doesn't take the half-filled form down with it.
const modalStack: symbol[] = [];

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function Modal({ title, subtitle, onClose, children, wide, dirty }: {
  title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean; dirty?: boolean;
}) {
  const [id] = useState(() => Symbol('modal'));
  const [askDiscard, setAskDiscard] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const requestClose = () => { if (dirty) setAskDiscard(true); else onClose(); };
  const requestCloseRef = useRef(requestClose);
  useEffect(() => { requestCloseRef.current = requestClose; });

  useEffect(() => {
    modalStack.push(id);
    return () => { const i = modalStack.lastIndexOf(id); if (i >= 0) modalStack.splice(i, 1); };
  }, [id]);

  // Focus in on open, back out on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const box = boxRef.current;
    if (box && !box.contains(document.activeElement)) {
      const first = box.querySelector<HTMLElement>('input:not([disabled]):not([type="hidden"]),textarea:not([disabled]),select:not([disabled])')
        ?? box.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? box).focus();
    }
    return () => { if (opener && document.contains(opener)) opener.focus(); };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== id) return;
      if (e.key === 'Escape') { e.preventDefault(); requestCloseRef.current(); return; }
      if (e.key === 'Tab' && boxRef.current) {
        const items = Array.from(boxRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => el.offsetParent !== null || el === document.activeElement);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40" onClick={requestClose}>
      <div
        ref={boxRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full ${wide ? 'max-w-lg' : 'max-w-md'} max-h-[90vh] overflow-y-auto p-6 space-y-4 outline-none`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">{title}</h2>
            {subtitle && <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{subtitle}</p>}
          </div>
          <button type="button" onClick={requestClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-xl w-9 h-9 -m-2 rounded-lg flex items-center justify-center">✕</button>
        </div>
        {askDiscard && (
          <div role="alertdialog" aria-label="Discard changes?" className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3 flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-amber-800 dark:text-amber-200 flex-1 min-w-[10rem]">Discard your changes?</p>
            <button type="button" onClick={() => setAskDiscard(false)} className="rounded-lg border border-gray-200 dark:border-gray-600 px-3 py-1.5 text-sm text-gray-600 dark:text-gray-300 hover:bg-white dark:hover:bg-gray-700">Keep editing</button>
            <button type="button" onClick={onClose} className="rounded-lg bg-rose-500 hover:bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white">Discard</button>
          </div>
        )}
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

// Shown instead of the empty state when a load fails, so "couldn't load"
// never looks like "you have nothing".
export function LoadError({ what = 'this', onRetry, className = '' }: { what?: string; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={`${cardCls} p-6 text-center ${className}`}>
      <p className="text-2xl mb-2" aria-hidden>⚠️</p>
      <p className="font-semibold text-gray-900 dark:text-white">Couldn’t load {what}</p>
      <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
        Check your connection. If Velora was idle, the server may still be waking up.
      </p>
      {onRetry && (
        <button type="button" onClick={onRetry} className={`${primaryBtn} mt-4`}>Try again</button>
      )}
    </div>
  );
}

// Pulse placeholder rows while a list loads (instead of "Loading…" text).
export function ListSkeleton({ rows = 4, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={`${cardCls} p-4 flex items-center gap-4 animate-pulse`}>
          <div className="h-10 w-10 rounded-full bg-gray-200 dark:bg-gray-700" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-1/3 rounded bg-gray-200 dark:bg-gray-700" />
            <div className="h-3 w-1/4 rounded bg-gray-100 dark:bg-gray-700/60" />
          </div>
          <div className="h-4 w-16 rounded bg-gray-200 dark:bg-gray-700" />
        </div>
      ))}
    </div>
  );
}

// A label wrapped around ONE input, so clicking the label focuses it and
// screen readers read the label. Don't wrap chip groups (buttons) in it.
export function Field({ label, hint, children, className = '' }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className={labelCls}>{label}</span>
      {children}
      {hint && <span className="block text-xs text-gray-400 dark:text-gray-500 mt-1">{hint}</span>}
    </label>
  );
}

// Spread on amount inputs: the number keypad on phones, and the mouse wheel
// doesn't change the amount by accident on desktop.
export const amountInputProps = {
  inputMode: 'decimal' as const,
  onWheel: (e: WheelEvent<HTMLInputElement>) => e.currentTarget.blur(),
};
