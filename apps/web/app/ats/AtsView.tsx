'use client';

import { useRef, useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { apiUpload } from '@/lib/api';
import { PageHeader, SlowSaveHint, cardCls, inputCls, labelCls, primaryBtn } from '@/components/ui';

// Website version of the phone's ATS Check: upload a resume, paste a job
// description, and get a match score from POST /ats/review.

export interface AtsCheck { key: string; label: string; ok: boolean; hint: string }
export interface AtsResult {
  score: number;
  coverage: number;
  matched: string[];
  missing: string[];
  checks: AtsCheck[];
  keywordCount: number;
  resumeWordCount: number;
  jobTitle: string | null;
}

const MAX_BYTES = 10 * 1024 * 1024;
const MIN_JD = 40;
const SHOW_MISSING = 14;

// PDF or image only. Some browsers leave File.type empty, so fall back to the name.
export function resumeMime(file: File): string | null {
  const type = file.type.toLowerCase();
  if (type === 'application/pdf' || type.startsWith('image/')) return type;
  if (type) return null;
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (/\.(jpe?g)$/.test(name)) return 'image/jpeg';
  if (/\.(png|webp|gif|bmp|heic|heif|tiff?)$/.test(name)) return `image/${name.split('.').pop()}`;
  return null;
}

function verdict(score: number) {
  if (score >= 75) return { label: 'Strong match', text: 'text-emerald-600 dark:text-emerald-400', ring: 'border-emerald-500' };
  if (score >= 50) return { label: 'Decent — a few fixes', text: 'text-amber-600 dark:text-amber-400', ring: 'border-amber-500' };
  return { label: 'Needs work', text: 'text-rose-600 dark:text-rose-400', ring: 'border-rose-500' };
}

export default function AtsView({ initialTitle = '', initialJd = '' }: { initialTitle?: string; initialJd?: string }) {
  const { getToken } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);

  const [resume, setResume] = useState<File | null>(null);
  const [jd, setJd] = useState(initialJd);
  const [title, setTitle] = useState(initialTitle);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AtsResult | null>(null);
  const [dragOver, setDragOver] = useState(false);

  function pick(file: File | undefined) {
    if (!file) return;
    if (!resumeMime(file)) { setError('Upload your resume as a PDF or an image.'); return; }
    if (file.size > MAX_BYTES) { setError('Resume must be under 10MB.'); return; }
    setResume(file);
    setError(null);
  }

  async function review() {
    if (!resume) { setError('Pick your resume first.'); return; }
    if (jd.trim().length < MIN_JD) { setError('Paste a fuller job description (a sentence or two).'); return; }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('You are signed out. Sign in and try again.');
      const mime = resumeMime(resume) ?? resume.type;
      // Re-label files the browser gave no type, so the server accepts them.
      const file = resume.type ? resume : new File([resume], resume.name, { type: mime });
      const fd = new FormData();
      fd.append('file', file, resume.name);
      fd.append('jobDescription', jd.trim());
      if (title.trim()) fd.append('jobTitle', title.trim());
      setResult(await apiUpload<AtsResult>('/ats/review', token, fd));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Something went wrong. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="📝 ATS Check"
        subtitle="See how well your resume matches a job before you apply."
      />

      <p className="text-sm text-gray-500 dark:text-gray-400 mb-5 leading-relaxed">
        Your resume is read and scored on our server with simple rules — no AI. It is not saved:
        we check it, show you the result, and drop it.
      </p>

      <div className="space-y-4">
        {/* Resume picker (click or drop a file) */}
        <div>
          <span className={labelCls}>Resume</span>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => { e.preventDefault(); setDragOver(false); pick(e.dataTransfer.files?.[0]); }}
            className={`${cardCls} w-full flex items-center gap-3 p-4 text-left hover:bg-gray-50 dark:hover:bg-gray-800 ${
              dragOver ? 'ring-2 ring-violet-400' : ''
            }`}
          >
            <span className="text-2xl" aria-hidden>{resume ? '📄' : '📎'}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-gray-900 dark:text-white truncate">
                {resume ? resume.name : 'Pick your resume'}
              </span>
              <span className="block text-xs text-gray-400 mt-0.5">
                {resume ? 'Click to choose a different file' : 'PDF or image (photo/scan), up to 10MB — or drop it here'}
              </span>
            </span>
            {resume && <span className="text-xs font-bold text-violet-600 dark:text-violet-300">Change</span>}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,image/*"
            className="hidden"
            data-testid="resume-input"
            onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }}
          />
        </div>

        <div>
          <label htmlFor="ats-title" className={labelCls}>Job title (optional)</label>
          <input
            id="ats-title"
            className={inputCls}
            placeholder="e.g. Frontend Developer"
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="ats-jd" className={labelCls}>Job description</label>
          <textarea
            id="ats-jd"
            className={`${inputCls} min-h-[160px]`}
            placeholder="Paste the job description here…"
            value={jd}
            onChange={e => setJd(e.target.value)}
          />
        </div>

        <button type="button" onClick={review} disabled={loading} className={`w-full ${primaryBtn} py-3`}>
          {loading ? 'Checking…' : result ? 'Review again' : 'Review my resume'}
        </button>
        {loading && <SlowSaveHint />}

        {error && <p role="alert" className="text-sm text-center text-rose-600 dark:text-rose-400">{error}</p>}
      </div>

      {result && !loading && <AtsReport result={result} />}
    </div>
  );
}

function AtsReport({ result }: { result: AtsResult }) {
  const v = verdict(result.score);
  const shownMissing = result.missing.slice(0, SHOW_MISSING);
  const extra = result.missing.length - shownMissing.length;

  return (
    <section aria-label="ATS result" className="mt-6 space-y-4">
      <div className={`${cardCls} p-5 flex items-center gap-5`}>
        <div className={`h-24 w-24 shrink-0 rounded-full border-[6px] ${v.ring} flex flex-col items-center justify-center`}>
          <span data-testid="ats-score" className={`text-3xl font-extrabold ${v.text}`}>{result.score}</span>
          <span className="text-xs text-gray-400 -mt-1">/100</span>
        </div>
        <div className="min-w-0">
          {result.jobTitle && (
            <p className="text-sm text-gray-500 dark:text-gray-400">🎯 For: <span className="font-semibold text-gray-900 dark:text-white">{result.jobTitle}</span></p>
          )}
          <p className={`text-xl font-extrabold ${v.text}`}>{v.label}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {result.coverage}% of the job&apos;s key terms are in your resume
          </p>
        </div>
      </div>

      {result.matched.length > 0 && (
        <div>
          <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-2">✅ Matched keywords</h3>
          <ul className="flex flex-wrap gap-1.5">
            {result.matched.map(k => (
              <li key={k} className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300">
                {k}
              </li>
            ))}
          </ul>
        </div>
      )}

      {shownMissing.length > 0 && (
        <div>
          <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-2">⚠️ Missing — add these if they&apos;re true for you</h3>
          <ul className="flex flex-wrap gap-1.5">
            {shownMissing.map(k => (
              <li key={k} className="rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-semibold text-gray-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300">
                {k}
              </li>
            ))}
          </ul>
          {extra > 0 && <p className="text-xs text-gray-400 mt-1.5">+{extra} more</p>}
        </div>
      )}

      <div>
        <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-2">📋 Resume checks</h3>
        <ul className="space-y-2">
          {result.checks.map(chk => (
            <li key={chk.key} className={`${cardCls} p-3 flex gap-3 items-start`}>
              <span aria-hidden className="mt-0.5">{chk.ok ? '✅' : '❌'}</span>
              <div>
                <p className="text-sm font-semibold text-gray-900 dark:text-white">
                  {chk.label}
                  <span className="sr-only">{chk.ok ? ' — passed' : ' — needs a fix'}</span>
                </p>
                {!chk.ok && <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">{chk.hint}</p>}
              </div>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-xs italic text-gray-400 leading-relaxed">
        A guide, not a guarantee — every ATS scores differently. Only add skills you genuinely have.
      </p>
    </section>
  );
}
