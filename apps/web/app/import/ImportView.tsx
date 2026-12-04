'use client';

import { useState } from 'react';
import { Chips } from '@/components/ui';
import StatementImport from './StatementImport';
import TakeoutUploader from './TakeoutUploader';

type Mode = 'statement' | 'takeout';

const MODES: { value: Mode; label: string }[] = [
  { value: 'statement', label: '🏦 Bank statement' },
  { value: 'takeout', label: '📦 Google Pay (Takeout)' },
];

export default function ImportView() {
  const [mode, setMode] = useState<Mode>('statement');

  return (
    <div>
      <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">Import Transactions</h1>
      <p className="text-gray-500 dark:text-gray-400 mb-6">
        {mode === 'statement'
          ? 'Upload a bank statement PDF, or a photo or screenshot of one.'
          : 'Upload your Google Takeout JSON file to import your full transaction history.'}
      </p>

      <div className="mb-6">
        <Chips options={MODES} value={mode} onChange={setMode} />
      </div>

      {mode === 'statement' ? (
        <StatementImport />
      ) : (
        <>
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 p-8 mb-6">
            <h2 className="font-semibold text-gray-700 dark:text-gray-200 mb-4">
              How to get your Takeout file
            </h2>
            <ol className="list-decimal list-inside space-y-2 text-sm text-gray-600 dark:text-gray-300">
              <li>Go to <span className="font-mono bg-gray-100 dark:bg-gray-700 dark:text-gray-200 px-1 rounded">takeout.google.com</span></li>
              <li>Click <strong>Deselect all</strong>, then select <strong>Google Pay</strong></li>
              <li>Click <strong>Next step</strong> → <strong>Create export</strong></li>
              <li>Download the ZIP and extract the <strong>.json</strong> file inside</li>
              <li>Upload the JSON file below</li>
            </ol>
          </div>
          <TakeoutUploader />
        </>
      )}
    </div>
  );
}
