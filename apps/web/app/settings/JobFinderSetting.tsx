'use client';

import { useJobFinder } from '@/lib/explore';

// Job Finder switch — same as the phone's Settings toggle. Off by default;
// turning it on adds Jobs and ATS Check to the Explore menu. Saved in this browser.
export default function JobFinderSetting() {
  const { enabled, setEnabled } = useJobFinder();

  return (
    <section className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-6 mt-6 flex items-center gap-4">
      <div className="flex-1">
        <h2 id="job-finder-label" className="font-semibold text-gray-800 dark:text-gray-100">💼 Job Finder</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          Search jobs worldwide — remote or on-site — filtered by role, salary and experience, and check
          your resume against a job. Off by default; turning it on adds Jobs and ATS Check to the Explore
          menu. Saved in this browser.
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-labelledby="job-finder-label"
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
