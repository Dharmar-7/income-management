'use client';

import { useId, type ReactNode } from 'react';
import Link from 'next/link';
import { cardCls, inputCls, primaryBtn } from '@/components/ui';

// Shared building blocks for the Velora Brain panels (web twin of
// apps/mobile/components/brain/ui.tsx), so all four tabs share one look.

// Text colours for verdicts and values (light + dark).
export const tone = {
  text: 'text-gray-900 dark:text-white',
  success: 'text-emerald-600 dark:text-emerald-400',
  warning: 'text-amber-600 dark:text-amber-400',
  orange: 'text-orange-600 dark:text-orange-400',
  danger: 'text-rose-600 dark:text-rose-400',
} as const;
export type Tone = keyof typeof tone;

export const linkCls = 'text-sm font-bold text-indigo-600 dark:text-indigo-300 hover:underline text-left';

export function Card({ title, right, children, className = '' }: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`${cardCls} p-5 space-y-3 ${className}`}>
      {(title || right) && (
        <div className="flex items-center justify-between gap-2">
          {title ? <h2 className="text-[15px] font-bold text-gray-900 dark:text-white">{title}</h2> : <span />}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{children}</p>;
}

export function Faint({ children }: { children: ReactNode }) {
  return <p className="text-xs text-gray-400 dark:text-gray-500 leading-relaxed">{children}</p>;
}

export function Big({ children, color = 'text' }: { children: ReactNode; color?: Tone }) {
  return <p className={`text-3xl font-extrabold ${tone[color]}`}>{children}</p>;
}

export function ListRow({ label, value, sub, valueColor = 'text' }: { label: string; value: string; sub?: string; valueColor?: Tone }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{label}</p>
        {sub ? <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 leading-snug">{sub}</p> : null}
      </div>
      <p className={`text-sm font-extrabold whitespace-nowrap ${tone[valueColor]}`}>{value}</p>
    </div>
  );
}

export function Pill({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-3.5 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
        active
          ? 'border-indigo-500 bg-indigo-600 text-white dark:bg-indigo-500'
          : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
      }`}
    >
      {label}
    </button>
  );
}

export function PillRow({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2">{children}</div>;
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return <p className="text-xs font-extrabold uppercase tracking-wide text-gray-400 dark:text-gray-500">{children}</p>;
}

/** A labelled rupee/number input. Keeps the raw text; callers parse with toNum(). */
export function NumberField({ label, value, onChange, placeholder, hint }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-extrabold uppercase tracking-wide text-gray-400 dark:text-gray-500">{label}</label>
      <input
        id={id}
        className={inputCls}
        value={value}
        onChange={e => onChange(e.target.value.replace(/[^0-9.]/g, ''))}
        inputMode="decimal"
        placeholder={placeholder ?? '0'}
      />
      {hint ? <p className="text-xs text-gray-400 dark:text-gray-500 leading-relaxed">{hint}</p> : null}
    </div>
  );
}

export const toNum = (v: string) => {
  const n = Number(v);
  return isFinite(n) && n > 0 ? n : 0;
};

/** On/off switch (the phone's Switch). */
export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 cursor-pointer">
      <span className="text-sm text-gray-900 dark:text-white">{label}</span>
      <input type="checkbox" role="switch" className="sr-only peer" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span
        aria-hidden="true"
        className="relative inline-block h-6 w-11 shrink-0 rounded-full bg-gray-300 dark:bg-gray-600 transition-colors peer-checked:bg-indigo-600 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"
      />
    </label>
  );
}

export function Empty({ emoji, text, action, href }: { emoji: string; text: string; action?: string; href?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-7 px-3 text-center">
      <span className="text-4xl">{emoji}</span>
      <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed max-w-md">{text}</p>
      {action && href ? <Link href={href} className={primaryBtn}>{action}</Link> : null}
    </div>
  );
}
