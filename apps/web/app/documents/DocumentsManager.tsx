'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import {
  cardCls, Chips, ConfirmDialog, type ConfirmData, ghostBtn, inputCls, labelCls, Modal, PageHeader, primaryBtn, SlowSaveHint,
} from '@/components/ui';

// Web version of the mobile Documents vault: upload images/PDFs (max 10 MB),
// grouped by category, with expiry warnings. Viewing fetches the file once.

interface DocMeta {
  id: string;
  name: string;
  category: string;
  mimeType: string;
  size: number;
  note: string | null;
  expiresAt: string | null;
  createdAt: string;
}

const CATEGORIES = ['Insurance', 'ID', 'Vehicle', 'Warranty', 'Receipt', 'Other'];
const MAX_BYTES = 10 * 1024 * 1024;

export function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function expiryInfo(iso: string | null) {
  if (!iso) return null;
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);
  const label = new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  if (days < 0) return { text: `Expired ${label}`, urgent: true };
  if (days <= 30) return { text: `Expires ${label}`, urgent: true };
  return { text: `Valid till ${label}`, urgent: false };
}

const iconFor = (mime: string) => (mime === 'application/pdf' ? '📄' : mime.startsWith('image') ? '🖼️' : '📎');

export default function DocumentsManager() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<DocMeta | null>(null);
  const [confirm, setConfirm] = useState<ConfirmData | null>(null);

  const { data, isLoading } = useQuery<DocMeta[]>({
    queryKey: ['documents'],
    queryFn: async () => apiFetch('/documents', (await getToken())!),
    staleTime: 2 * 60 * 1000,
  });
  const docs = useMemo(() => data ?? [], [data]);
  const groups = useMemo(() => {
    const map = new Map<string, DocMeta[]>();
    for (const d of docs) map.set(d.category, [...(map.get(d.category) ?? []), d]);
    return [...map.entries()];
  }, [docs]);
  const expiring = docs.filter(d => expiryInfo(d.expiresAt)?.urgent);

  function remove(d: DocMeta) {
    setViewing(null);
    setConfirm({
      title: 'Delete document', icon: '🗑️', confirmLabel: 'Delete', destructive: true,
      message: `Delete "${d.name}"? This cannot be undone.`,
      onConfirm: async () => {
        try {
          await apiFetch(`/documents/${d.id}`, (await getToken())!, { method: 'DELETE' });
          qc.invalidateQueries({ queryKey: ['documents'] });
          toast.show(`Deleted “${d.name}”`, { type: 'success' });
        } catch {
          toast.show('Couldn’t delete the document.', { type: 'error' });
        }
      },
    });
  }

  return (
    <>
      <PageHeader
        title="Documents"
        subtitle="A private vault for insurance, IDs, warranties and receipts. Images and PDFs up to 10 MB."
        action={<button onClick={() => setAdding(true)} className={primaryBtn}>＋ Add document</button>}
      />

      {expiring.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-500/30 p-4 mb-6 text-sm text-amber-800 dark:text-amber-200">
          ⚠️ {expiring.length} document{expiring.length === 1 ? '' : 's'} expired or expiring within 30 days: {expiring.map(d => d.name).join(', ')}
        </div>
      )}

      {isLoading && <p className="text-gray-400 text-sm">Loading…</p>}
      {!isLoading && docs.length === 0 && (
        <div className={`${cardCls} p-8 text-center max-w-xl`}>
          <p className="text-4xl">🗂️</p>
          <h3 className="text-lg font-bold text-gray-900 dark:text-white mt-2">No documents yet</h3>
          <p className="text-sm text-gray-500 mt-1">Keep your policy papers, ID copies and bills here, with reminders before they expire.</p>
        </div>
      )}

      <div className="space-y-6">
        {groups.map(([cat, items]) => (
          <section key={cat}>
            <h2 className="font-bold text-gray-900 dark:text-white mb-2">{cat} <span className="text-gray-400 font-normal text-sm">({items.length})</span></h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map(d => {
                const exp = expiryInfo(d.expiresAt);
                return (
                  <div key={d.id} className={`${cardCls} p-4 flex items-start gap-3`}>
                    <button onClick={() => setViewing(d)} className="flex items-start gap-3 flex-1 min-w-0 text-left" title="Open">
                      <span className="text-2xl">{iconFor(d.mimeType)}</span>
                      <span className="min-w-0">
                        <span className="block font-semibold text-gray-900 dark:text-white truncate">{d.name}</span>
                        <span className="block text-xs text-gray-500">{formatSize(d.size)} · added {new Date(d.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                        {exp && <span className={`block text-xs font-semibold mt-0.5 ${exp.urgent ? 'text-rose-500' : 'text-gray-500'}`}>{exp.text}</span>}
                        {d.note && <span className="block text-xs italic text-gray-400 truncate">{d.note}</span>}
                      </span>
                    </button>
                    <button onClick={() => remove(d)} className="text-gray-300 hover:text-rose-500" aria-label={`Delete ${d.name}`}>🗑</button>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {adding && (
        <UploadModal
          onClose={() => setAdding(false)}
          onSaved={name => { setAdding(false); qc.invalidateQueries({ queryKey: ['documents'] }); toast.show(`Saved “${name}”`, { type: 'success' }); }}
        />
      )}
      {viewing && <Viewer doc={viewing} onClose={() => setViewing(null)} onDelete={() => remove(viewing)} />}
      {confirm && <ConfirmDialog data={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}

// Turn a data: URI into a blob: URL, which browsers display in an iframe and
// allow opening in a new tab (data: PDFs are blocked from top-level navigation).
function dataUriToObjectUrl(dataUri: string) {
  const [head, b64 = ''] = dataUri.split(',');
  const mime = head.match(/data:([^;]+)/)?.[1] ?? 'application/octet-stream';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

function Viewer({ doc, onClose, onDelete }: { doc: DocMeta; onClose: () => void; onDelete: () => void }) {
  const { getToken } = useAuth();
  const { data, isLoading, error } = useQuery<DocMeta & { dataUri: string }>({
    queryKey: ['document', doc.id],
    queryFn: async () => apiFetch(`/documents/${doc.id}`, (await getToken())!),
    staleTime: 60 * 60 * 1000, // the file never changes
  });
  const url = useMemo(() => (data?.dataUri ? dataUriToObjectUrl(data.dataUri) : null), [data]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const ext = doc.mimeType === 'application/pdf' ? 'pdf' : doc.mimeType.split('/')[1] ?? 'bin';

  return (
    <Modal title={doc.name} subtitle={`${doc.category} · ${formatSize(doc.size)}`} onClose={onClose} wide>
      {isLoading && <p className="text-sm text-gray-400 text-center py-10">Opening…</p>}
      {error && <p className="text-sm text-rose-500">Couldn’t open this document. Try again.</p>}
      {url && (doc.mimeType.startsWith('image')
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={url} alt={doc.name} className="w-full rounded-xl" />
        : doc.mimeType === 'application/pdf'
          ? <iframe src={url} title={doc.name} className="w-full h-[60vh] rounded-xl border border-gray-100 dark:border-white/10" />
          : <p className="text-sm text-gray-500">This file type can’t be previewed. Download it below.</p>)}
      <div className="flex gap-3">
        <button onClick={onDelete} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-rose-500 border border-rose-200 dark:border-rose-500/30">Delete</button>
        {url && <a href={url} target="_blank" rel="noreferrer" className={`flex-1 text-center ${ghostBtn}`}>Open in new tab</a>}
        {url && <a href={url} download={`${doc.name}.${ext}`} className={`flex-1 text-center ${primaryBtn}`}>Download</a>}
      </div>
    </Modal>
  );
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function UploadModal({ onClose, onSaved }: { onClose: () => void; onSaved: (name: string) => void }) {
  const { getToken } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Other');
  const [expiresAt, setExpiresAt] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function choose(f: File | undefined) {
    if (!f) return;
    if (!(f.type === 'application/pdf' || f.type.startsWith('image/'))) { setError('Choose an image or a PDF.'); return; }
    if (f.size > MAX_BYTES) { setError('Maximum size is 10 MB. Try a compressed PDF or a photo instead.'); return; }
    setError('');
    setFile(f);
    setPreview(f.type.startsWith('image/') ? URL.createObjectURL(f) : null);
    if (!name) setName(f.name.replace(/\.[^.]+$/, ''));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) { setError('Choose a file first.'); return; }
    if (!name.trim()) { setError('Give the document a name.'); return; }
    setSaving(true);
    setError('');
    try {
      await apiFetch('/documents', (await getToken())!, {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(), category, mimeType: file.type, dataBase64: await readAsBase64(file),
          note: note.trim() || undefined, expiresAt: expiresAt || undefined,
        }),
      });
      onSaved(name.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Please try again (max 10 MB).');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Add document" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <div
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}
          onClick={() => inputRef.current?.click()}
          className="rounded-2xl border-2 border-dashed border-gray-200 dark:border-gray-600 p-6 text-center cursor-pointer hover:border-indigo-300"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview ? <img src={preview} alt="" className="max-h-48 mx-auto rounded-lg" />
            : file ? <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">📄 {file.name} · {formatSize(file.size)}</p>
              : <p className="text-sm text-gray-500">Drop an image or PDF here, or <span className="text-indigo-600 font-semibold">browse</span></p>}
          <input ref={inputRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={e => choose(e.target.files?.[0])} aria-label="Choose file" />
        </div>
        <div>
          <label className={labelCls}>Name</label>
          <input className={inputCls} value={name} onChange={e => setName(e.target.value)} maxLength={200} placeholder="e.g. Car insurance 2026" />
        </div>
        <div>
          <label className={labelCls}>Category</label>
          <Chips options={CATEGORIES.map(c => ({ value: c, label: c }))} value={category} onChange={setCategory} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Expires on <span className="text-gray-300">(optional)</span></label>
            <input type="date" className={inputCls} value={expiresAt} onChange={e => setExpiresAt(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Note <span className="text-gray-300">(optional)</span></label>
            <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} maxLength={300} />
          </div>
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={saving} className={`flex-1 ${primaryBtn}`}>{saving ? 'Uploading…' : 'Save document'}</button>
        </div>
        {saving && <SlowSaveHint />}
      </form>
    </Modal>
  );
}
