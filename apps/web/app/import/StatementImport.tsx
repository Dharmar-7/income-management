'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch, apiUpload } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { Modal, cardCls, ghostBtn, inputCls, primaryBtn } from '@/components/ui';
import StatementReview from './StatementReview';
import SkippedRows from './SkippedRows';
import type { Category, CommitResult, CommitRow, ParsedRow, SkippedRow } from './statementTypes';

// Website version of the phone's bank-statement import (PDF or photo):
// pick → parse on the server → (password if the PDF is locked) → review →
// commit → summary, with "add anyway" for rows that looked like duplicates.

export const MAX_STATEMENT_BYTES = 15 * 1024 * 1024;

type Status = 'idle' | 'parsing' | 'review' | 'committing' | 'done' | 'error';

// PDF or image only. Some browsers leave File.type empty, so fall back to the name.
export function statementMime(file: File): string | null {
  const type = file.type.toLowerCase();
  if (type === 'application/pdf' || type.startsWith('image/')) return type;
  if (type) return null;
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (/\.(jpe?g)$/.test(name)) return 'image/jpeg';
  if (/\.(png|webp|gif|bmp|heic|heif|tiff?)$/.test(name)) return `image/${name.split('.').pop()}`;
  return null;
}

function errText(e: unknown) {
  return e instanceof Error && e.message ? e.message : 'Something went wrong. Check your connection and try again.';
}

const plural = (n: number) => `${n} transaction${n === 1 ? '' : 's'}`;

export default function StatementImport() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [status, setStatus] = useState<Status>('idle');
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [parseId, setParseId] = useState(0);
  const [result, setResult] = useState<CommitResult | null>(null);
  const [skipped, setSkipped] = useState<SkippedRow[]>([]);
  const [skippedKey, setSkippedKey] = useState(0);
  const [bankId, setBankId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // Password-protected PDFs: keep the file and retry with the password.
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const { data: categories } = useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: async () => apiFetch('/transactions/categories', (await getToken())!),
    enabled: status === 'review' || status === 'committing',
  });

  // New rows change totals, lists, budgets, reports and bank balances.
  function refreshAfterImport() {
    for (const key of ['transactions', 'dashboard', 'banks', 'tx-history', 'tx-picker', 'budgets', 'report-monthly', 'report-annual']) {
      qc.invalidateQueries({ queryKey: [key] });
    }
  }

  function reset() {
    setStatus('idle');
    setError(null);
    setFile(null);
    setRows([]);
    setResult(null);
    setSkipped([]);
    setBankId(null);
    closePassword();
  }

  function closePassword() {
    setPwOpen(false);
    setPw('');
    setPwError(null);
  }

  async function pick(f: File | undefined) {
    if (!f) return;
    if (!statementMime(f)) { setError('Upload a PDF or a photo (PNG/JPG) of your statement.'); setStatus('error'); return; }
    if (f.size > MAX_STATEMENT_BYTES) { setError('File is too large. Maximum size is 15MB.'); setStatus('error'); return; }
    setFile(f);
    setError(null);
    setResult(null);
    closePassword();
    setStatus('parsing');
    try {
      await parse(f, undefined);
    } catch (e) {
      setError(errText(e));
      setStatus('error');
    }
  }

  // Used on the first pick and on each password retry. Opens the password
  // prompt if the server says the PDF is locked (422 + needsPassword).
  async function parse(f: File, password: string | undefined) {
    const token = await getToken();
    if (!token) throw new Error('You are signed out. Sign in and try again.');
    const mime = statementMime(f) ?? f.type;
    // Re-label files the browser gave no type, so the server accepts them.
    const upload = f.type ? f : new File([f], f.name, { type: mime });
    const fd = new FormData();
    fd.append('file', upload, f.name);
    if (password) fd.append('password', password);

    let data: { transactions?: ParsedRow[] };
    try {
      data = await apiUpload('/import/statement/parse', token, fd);
    } catch (e) {
      const { status: code, body } = e as { status?: number; body?: { needsPassword?: boolean; code?: string; message?: string } };
      if (code === 422 && body?.needsPassword) {
        setPwError(body.code === 'PASSWORD_INCORRECT' ? (body.message ?? 'Incorrect password.') : null);
        setPwOpen(true);
        setStatus('idle');
        return;
      }
      throw e;
    }

    const parsed = data.transactions ?? [];
    if (parsed.length === 0) throw new Error("Couldn't find any transactions in the file.");
    setRows(parsed);
    setParseId(n => n + 1);
    closePassword();
    setStatus('review');
  }

  async function submitPassword() {
    if (!file || !pw.trim() || pwBusy) return;
    setPwBusy(true);
    setPwError(null);
    try {
      await parse(file, pw.trim());
    } catch (e) {
      closePassword();
      setError(errText(e));
      setStatus('error');
    } finally {
      setPwBusy(false);
    }
  }

  async function commit(chosen: CommitRow[], bank: string | null) {
    setStatus('committing');
    setError(null);
    try {
      const token = await getToken();
      const res = await apiFetch<CommitResult>('/import/statement/commit', token!, {
        method: 'POST',
        body: JSON.stringify({ transactions: chosen, bankId: bank || undefined }),
      });
      setResult(res);
      setSkipped(res.skippedRows ?? []);
      setSkippedKey(k => k + 1);
      setBankId(bank);
      setStatus('done');
      refreshAfterImport();
      toast.show(
        res.skipped > 0
          ? `Imported ${plural(res.imported)}, ${res.skipped} not imported`
          : `Imported ${plural(res.imported)}`,
        { type: 'success' },
      );
    } catch (e) {
      // Stay on the review so the user's edits aren't lost.
      setError(errText(e));
      setStatus('review');
    }
  }

  // "Add anyway" for skipped rows the user confirmed are real transactions.
  async function addSkipped(picked: SkippedRow[]) {
    if (picked.length === 0) return;
    setAdding(true);
    try {
      const token = await getToken();
      const added = await apiFetch<CommitResult>('/import/statement/commit', token!, {
        method: 'POST',
        body: JSON.stringify({
          transactions: picked.map(r => r.transaction),
          bankId: bankId || undefined,
          force: true,
        }),
      });
      setResult(prev => prev && {
        ...prev,
        imported: prev.imported + added.imported,
        skipped: Math.max(0, prev.skipped - added.imported),
        failed: prev.failed + added.failed,
      });
      if (added.failed === 0) {
        setSkipped(prev => prev.filter(r => !picked.includes(r)));
        setSkippedKey(k => k + 1);
      }
      refreshAfterImport();
      toast.show(
        added.failed === 0 ? `Added ${plural(added.imported)}` : `Added ${added.imported}, ${added.failed} failed`,
        { type: added.failed === 0 ? 'success' : 'error' },
      );
    } catch (e) {
      toast.show(e instanceof Error && e.message ? e.message : 'Could not add them', { type: 'error' });
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className={`${cardCls} p-5 space-y-3`}>
        <h2 className="font-semibold text-gray-800 dark:text-gray-100">How it works</h2>
        <ul className="space-y-1.5 text-sm text-gray-600 dark:text-gray-300">
          <li>📄 Text PDFs are read directly</li>
          <li>📷 Photos and screenshots are read with free OCR (scanned PDFs: first 6 pages)</li>
          <li>🔒 Password-protected PDF? We&apos;ll ask for the password</li>
          <li>✅ You review and fix rows before anything is saved</li>
        </ul>
        <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
          Your file is read on our server with free, open-source tools (pdf-parse for PDFs, Tesseract for photos) — no AI.
          It is kept in memory only while it&apos;s read and is never stored.
        </p>
      </div>

      <div className={`${cardCls} p-5`}>
        {status === 'idle' && (
          <>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragOver={e => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={e => { e.preventDefault(); setDragOver(false); pick(e.dataTransfer.files?.[0]); }}
              className={`w-full border-2 border-dashed rounded-xl p-10 text-center transition-colors ${dragOver
                ? 'border-violet-500 bg-violet-50 dark:bg-violet-500/10'
                : 'border-gray-300 dark:border-gray-600 hover:border-violet-400 hover:bg-gray-50 dark:hover:bg-gray-800'}`}
            >
              <span className="block text-4xl mb-2" aria-hidden>🧾</span>
              <span className="block font-medium text-gray-700 dark:text-gray-200">Pick a statement PDF or photo</span>
              <span className="block text-sm text-gray-400 mt-1">or drop it here — up to 15MB</span>
            </button>
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,image/*"
              className="hidden"
              data-testid="statement-input"
              onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }}
            />
          </>
        )}

        {status === 'parsing' && (
          <div className="text-center py-10" role="status">
            <div className="text-4xl mb-3 animate-pulse" aria-hidden>⏳</div>
            <p className="font-medium text-gray-700 dark:text-gray-200">Reading your statement…</p>
            <p className="text-sm text-gray-400 mt-1">Photos and scanned PDFs take longer.</p>
            <SlowParseHint />
          </div>
        )}

        {(status === 'review' || status === 'committing') && (
          <StatementReview
            key={parseId}
            rows={rows}
            categories={categories ?? []}
            committing={status === 'committing'}
            error={error}
            onCancel={reset}
            onConfirm={commit}
          />
        )}

        {status === 'done' && result && (
          <div className="space-y-5">
            <div className="text-center">
              <div className="text-4xl mb-2" aria-hidden>✅</div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">Import complete</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{result.message}</p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Stat value={result.imported} label="Imported" cls="bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" />
              <Stat value={result.skipped} label="Already there" cls="bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" />
              <Stat value={result.failed} label="Failed" cls="bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" />
            </div>
            <SkippedRows key={skippedKey} rows={skipped} adding={adding} onAdd={addSkipped} />
            <div className="flex gap-3">
              <Link href="/transactions" className={`flex-1 text-center ${primaryBtn}`}>View transactions</Link>
              <button type="button" onClick={reset} className={`flex-1 ${ghostBtn}`}>Import another statement</button>
            </div>
          </div>
        )}

        {status === 'error' && (
          <div className="text-center py-6">
            <div className="text-4xl mb-2" aria-hidden>❌</div>
            <p role="alert" className="text-sm text-rose-600 dark:text-rose-400 mb-4">{error}</p>
            <button type="button" onClick={reset} className={primaryBtn}>Try again</button>
          </div>
        )}
      </div>

      {pwOpen && (
        <Modal
          title="🔒 Password-protected PDF"
          onClose={() => { if (!pwBusy) reset(); }}
        >
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {file?.name ? `“${file.name}” is locked. ` : ''}Enter the password used to open this statement.
          </p>
          <form
            onSubmit={e => { e.preventDefault(); submitPassword(); }}
            className="space-y-3"
          >
            <input
              type="password"
              autoFocus
              autoComplete="off"
              aria-label="Statement password"
              placeholder="Statement password"
              className={`${inputCls} ${pwError ? 'border-rose-400' : ''}`}
              value={pw}
              onChange={e => setPw(e.target.value)}
            />
            {pwError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{pwError}</p>}
            <p className="text-xs text-gray-400 leading-relaxed">
              💡 Bank PDFs are often locked with your PAN, account number or date of birth — check the email it came in.
            </p>
            <div className="flex gap-3">
              <button type="button" onClick={reset} disabled={pwBusy} className={`flex-1 ${ghostBtn}`}>Cancel</button>
              <button type="submit" disabled={pwBusy || !pw.trim()} className={`flex-1 ${primaryBtn}`}>
                {pwBusy ? 'Unlocking…' : 'Unlock'}
              </button>
            </div>
            {pwBusy && <SlowParseHint />}
          </form>
        </Modal>
      )}
    </div>
  );
}

function Stat({ value, label, cls }: { value: number; label: string; cls: string }) {
  return (
    <div className={`rounded-xl p-3 text-center ${cls}`}>
      <div className="text-2xl font-extrabold">{value}</div>
      <div className="text-xs mt-0.5">{label}</div>
    </div>
  );
}

// After 5 s, explain the wait: OCR is slow and the free server sleeps when idle.
function SlowParseHint() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 5000);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <p className="text-xs text-gray-500 dark:text-gray-400 text-center mt-3">
      Still working… reading a photo can take a minute, and the server may be waking up.
    </p>
  );
}
