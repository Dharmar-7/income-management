'use client';

import { createContext, useCallback, useContext, useRef, useState, ReactNode } from 'react';

// Small toast system (bottom-centre), matching the mobile app's toasts:
// a message, a type, and an optional action button (e.g. "View").

type ToastType = 'success' | 'error' | 'info';

interface ToastOptions {
  type?: ToastType;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface Toast extends ToastOptions {
  id: number;
  message: string;
}

const ToastContext = createContext<{ show: (message: string, opts?: ToastOptions) => void }>({
  show: () => {},
});

const COLORS: Record<ToastType, string> = {
  success: 'border-emerald-400/50 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/90 dark:text-emerald-100',
  error: 'border-rose-400/50 bg-rose-50 text-rose-900 dark:bg-rose-950/90 dark:text-rose-100',
  info: 'border-indigo-400/50 bg-white text-gray-900 dark:bg-gray-900/95 dark:text-gray-100',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts(t => t.filter(x => x.id !== id)), []);

  const show = useCallback((message: string, opts: ToastOptions = {}) => {
    const id = nextId.current++;
    setToasts(t => [...t.slice(-2), { id, message, ...opts }]);
    setTimeout(() => dismiss(id), opts.durationMs ?? (opts.actionLabel ? 6000 : 3500));
  }, [dismiss]);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] flex flex-col gap-2 w-[min(92vw,460px)]" aria-live="polite">
        {toasts.map(t => (
          <div
            key={t.id}
            role="status"
            className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${COLORS[t.type ?? 'info']}`}
            style={{ animation: 'dropdownIn 0.18s ease-out' }}
          >
            <span className="flex-1">{t.message}</span>
            {t.actionLabel && (
              <button
                onClick={() => { t.onAction?.(); dismiss(t.id); }}
                className="font-semibold text-indigo-600 dark:text-indigo-300 hover:underline"
              >
                {t.actionLabel}
              </button>
            )}
            <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="opacity-50 hover:opacity-100">✕</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
