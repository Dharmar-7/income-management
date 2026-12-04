'use client';

import Link from 'next/link';
import { useEmergencyMode } from '@/lib/safetyNet';

// Emergency Mode switch — same as the phone's Settings toggle. Saved in this
// browser (same key as the phone); when on, the dashboard leads with the
// survival panel.
export default function EmergencyModeSetting() {
  const { enabled, setEnabled } = useEmergencyMode();

  return (
    <section className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-6 mt-6 flex items-center gap-4">
      <div className="flex-1">
        <h2 id="emergency-mode-label" className="font-semibold text-gray-800 dark:text-gray-100">🛟 Emergency Mode</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          For if your income stops. Leads your dashboard with your runway, the essentials to cover
          and a first-week plan. Your <Link href="/safety-net" className="text-indigo-600 dark:text-indigo-300 hover:underline">Safety Net</Link> always
          lives in the Plan menu — this just brings it front and centre. Saved in this browser.
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-labelledby="emergency-mode-label"
        onClick={() => setEnabled(!enabled)}
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
          enabled ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-600'
        }`}
      >
        <span
          aria-hidden
          className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-6' : 'translate-x-1'}`}
        />
      </button>
    </section>
  );
}
