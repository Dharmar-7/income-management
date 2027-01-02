'use client';

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { useUndoDelete } from '@/lib/useUndoDelete';
import {
  cardCls, Chips, Field, formatINR, ghostBtn, inputCls, labelCls, ListSkeleton, LoadError, Modal, PageHeader,
  primaryBtn, SlowSaveHint, todayISO,
} from '@/components/ui';

// Web version of the mobile Calendar: occasions (birthdays, anniversaries,
// festivals…) plus everything dated in the app for the next 60 days (bills,
// income, EMIs, goals, reminders).

type Kind = 'bill' | 'income' | 'emi' | 'goal' | 'reminder' | 'event';
type EventType = 'BIRTHDAY' | 'ANNIVERSARY' | 'MEMORIAL' | 'FESTIVAL' | 'CUSTOM';

export interface CalEvent { date: string; kind: Kind; title: string; amount: number | null; icon: string }
export interface Occasion {
  id: string; title: string; type: EventType; date: string; isSelf: boolean;
  personName: string | null; notifyDaysBefore: number; note: string | null;
  icon: string; nextOccurrence: string; daysUntil: number; isToday: boolean; turning: number;
}

const KIND: Record<Kind, { label: string; cls: string }> = {
  bill: { label: 'Bill', cls: 'text-rose-500' },
  income: { label: 'Income', cls: 'text-emerald-600' },
  emi: { label: 'EMI', cls: 'text-indigo-700 dark:text-indigo-300' },
  goal: { label: 'Goal', cls: 'text-indigo-500' },
  reminder: { label: 'Reminder', cls: 'text-amber-500' },
  event: { label: 'Occasion', cls: 'text-violet-500' },
};

const TYPES: { value: EventType; label: string; icon: string; group: string }[] = [
  { value: 'BIRTHDAY', label: 'Birthday', icon: '🎂', group: 'Birthdays' },
  { value: 'ANNIVERSARY', label: 'Anniversary', icon: '💍', group: 'Anniversaries' },
  { value: 'FESTIVAL', label: 'Festival', icon: '🎊', group: 'Festivals' },
  { value: 'MEMORIAL', label: 'Memorial', icon: '🕯️', group: 'Memorials' },
  { value: 'CUSTOM', label: 'Other', icon: '🗓️', group: 'Others' },
];

const NOTIFY = [
  { value: '0', label: 'On the day' },
  { value: '1', label: '1 day before' },
  { value: '3', label: '3 days' },
  { value: '7', label: '1 week' },
];

function dayLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const diff = Math.round(
    (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000,
  );
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function untilLabel(days: number) {
  if (days === 0) return 'Today 🎉';
  if (days === 1) return 'Tomorrow';
  return `in ${days} days`;
}

export default function CalendarManager() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<{ editing: Occasion | null } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const cal = useQuery<CalEvent[]>({
    queryKey: ['calendar'],
    queryFn: async () => apiFetch('/calendar?days=60', (await getToken())!),
    staleTime: 2 * 60 * 1000,
  });
  const events = useQuery<Occasion[]>({
    queryKey: ['events'],
    queryFn: async () => apiFetch('/events', (await getToken())!),
    staleTime: 2 * 60 * 1000,
  });

  function invalidate() {
    qc.invalidateQueries({ queryKey: ['calendar'] });
    return qc.invalidateQueries({ queryKey: ['events'] });
  }

  const days = useMemo(() => {
    const out: { key: string; label: string; items: CalEvent[] }[] = [];
    for (const e of cal.data ?? []) {
      const key = todayISO(new Date(e.date)); // the local day, as in its label (not the UTC one)
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(e);
      else out.push({ key, label: dayLabel(e.date), items: [e] });
    }
    return out;
  }, [cal.data]);

  // Delete with Undo: the occasion disappears now; the server delete waits for the Undo window.
  const undo = useUndoDelete<Occasion>({
    commit: async o => apiFetch(`/events/${o.id}`, (await getToken())!, { method: 'DELETE' }),
    label: o => o.title,
    onDone: () => invalidate(),
  });

  const occasions = (events.data ?? []).filter(o => !undo.isHidden(o.id)); // soonest first
  const groups = TYPES.map(t => ({ ...t, items: occasions.filter(o => o.type === t.value) })).filter(g => g.items.length);

  function remove(o: Occasion) {
    setForm(null);
    undo.remove(o);
  }

  const occasionRow = (o: Occasion) => (
    <div key={o.id} className="flex items-center hover:bg-gray-50 dark:hover:bg-white/5">
      <button onClick={() => setForm({ editing: o })} className="flex-1 min-w-0 flex items-center gap-3 pl-4 py-3 text-left">
        <span className="text-xl">{o.icon}</span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-gray-900 dark:text-white truncate">{o.title}</span>
          <span className="block text-xs text-gray-500">
            {untilLabel(o.daysUntil)}
            {o.type === 'BIRTHDAY' && o.turning > 0 ? ` · turning ${o.turning}` : ''}
            {o.isSelf ? ' · you' : o.personName ? ` · ${o.personName}` : ''}
          </span>
        </span>
        <span className="text-xs text-gray-400">{new Date(o.nextOccurrence).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
      </button>
      <button
        onClick={() => remove(o)}
        aria-label={`Delete ${o.title}`}
        title="Delete"
        className="px-4 py-3 text-base opacity-60 hover:opacity-100 focus-visible:opacity-100"
      >
        🗑️
      </button>
    </div>
  );

  const soon = occasions.filter(o => o.daysUntil <= 30);

  return (
    <>
      <PageHeader
        title="Calendar"
        subtitle="Occasions, bills, EMIs and reminders, all in one timeline."
        action={<button onClick={() => setForm({ editing: null })} className={primaryBtn}>＋ Occasion</button>}
      />


      <div className="grid gap-6 lg:grid-cols-2 items-start">
        <section>
          <h2 className="font-bold text-gray-900 dark:text-white mb-3">Occasions</h2>
          {events.isLoading && <ListSkeleton rows={3} label="Loading occasions" />}
          {events.isError && !events.data && <LoadError what="your occasions" onRetry={() => events.refetch()} />}
          {occasions.length === 0 && events.isSuccess && (
            <div className={`${cardCls} p-6 text-center`}>
              <p className="text-3xl">🎂</p>
              <p className="text-sm text-gray-500 mt-2">Add birthdays, anniversaries and festivals so you never miss one.</p>
            </div>
          )}
          {soon.length > 0 && (
            <div className={`${cardCls} divide-y divide-gray-100 dark:divide-white/5 mb-4 overflow-hidden`}>
              <p className="px-4 pt-3 pb-1 text-xs font-bold text-indigo-600 dark:text-indigo-300">Next 30 days</p>
              {soon.map(occasionRow)}
            </div>
          )}
          <div className="space-y-2">
            {groups.map(g => (
              <div key={g.value} className={`${cardCls} overflow-hidden`}>
                <button onClick={() => setOpen(p => ({ ...p, [g.value]: !p[g.value] }))} className="w-full flex items-center justify-between px-4 py-3" aria-expanded={!!open[g.value]}>
                  <span className="font-semibold text-gray-900 dark:text-white">{g.icon} {g.group} <span className="text-gray-400 font-normal">({g.items.length})</span></span>
                  <span className="text-gray-400">{open[g.value] ? '▾' : '▸'}</span>
                </button>
                {open[g.value] && <div className="divide-y divide-gray-100 dark:divide-white/5 border-t border-gray-100 dark:border-white/5">{g.items.map(occasionRow)}</div>}
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="font-bold text-gray-900 dark:text-white mb-3">Next 60 days</h2>
          {cal.isLoading && <ListSkeleton rows={3} label="Loading timeline" />}
          {cal.isError && !cal.data && <LoadError what="the timeline" onRetry={() => cal.refetch()} />}
          {days.length === 0 && cal.isSuccess && <p className="text-sm text-gray-500">Nothing dated in the next 60 days.</p>}
          <div className="space-y-3">
            {days.map(d => (
              <div key={d.key} className={`${cardCls} p-4`}>
                <p className="text-xs font-bold text-gray-500 mb-2">{d.label}</p>
                <div className="space-y-2">
                  {d.items.map((e, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <span className="text-lg">{e.icon}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-medium text-gray-900 dark:text-white truncate">{e.title}</span>
                        <span className={`block text-[11px] font-semibold ${KIND[e.kind].cls}`}>{KIND[e.kind].label}</span>
                      </span>
                      {e.amount != null && (
                        <span className={`text-sm font-bold ${e.kind === 'income' ? 'text-emerald-600' : 'text-gray-900 dark:text-white'}`}>
                          {e.kind === 'income' ? '+' : ''}{formatINR(e.amount)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {form && (
        <OccasionForm
          editing={form.editing}
          onClose={() => setForm(null)}
          onDelete={form.editing ? () => remove(form.editing!) : undefined}
          onSaved={msg => { setForm(null); invalidate(); toast.show(msg, { type: 'success' }); }}
        />
      )}
    </>
  );
}

function OccasionForm({ editing, onClose, onSaved, onDelete }: {
  editing: Occasion | null; onClose: () => void; onSaved: (msg: string) => void; onDelete?: () => void;
}) {
  const { getToken } = useAuth();
  const [title, setTitle] = useState(editing?.title ?? '');
  const [type, setType] = useState<EventType>(editing?.type ?? 'BIRTHDAY');
  const [date, setDate] = useState(editing ? todayISO(new Date(editing.date)) : '');
  const [isSelf, setIsSelf] = useState(editing?.isSelf ?? false);
  const [personName, setPersonName] = useState(editing?.personName ?? '');
  const [notify, setNotify] = useState(String(editing?.notifyDaysBefore ?? 0));
  const [note, setNote] = useState(editing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const snapshot = JSON.stringify([title, type, date, isSelf, personName, notify, note]);
  const [initial] = useState(snapshot);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !date) { setError('Title and date are required.'); return; }
    setSaving(true);
    setError('');
    try {
      const body = {
        title: title.trim(), type, date, isSelf,
        personName: isSelf ? null : (personName.trim() || null),
        notifyDaysBefore: Number(notify),
        note: note.trim() || (editing ? null : undefined),
      };
      const token = (await getToken())!;
      if (editing) await apiFetch(`/events/${editing.id}`, token, { method: 'PATCH', body: JSON.stringify(body) });
      else await apiFetch('/events', token, { method: 'POST', body: JSON.stringify(body) });
      onSaved(editing ? `Saved “${title.trim()}”` : `Added “${title.trim()}”`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t save the occasion.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={editing ? 'Edit occasion' : 'New occasion'} onClose={onClose} wide dirty={!saving && snapshot !== initial}>
      <form onSubmit={submit} className="space-y-4">
        <div role="group" aria-label="Type">
          <span className={labelCls}>Type</span>
          <Chips options={TYPES.map(t => ({ value: t.value, label: `${t.icon} ${t.label}` }))} value={type} onChange={setType} />
        </div>
        <Field label="Title">
          <input autoFocus className={inputCls} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Amma’s birthday, Diwali" maxLength={100} />
        </Field>
        <Field label={`Date${type === 'BIRTHDAY' ? ' (birth date, for “turning N”)' : ''}`} hint="Repeats every year on this day.">
          <input type="date" className={inputCls} value={date} onChange={e => setDate(e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
          <input type="checkbox" checked={isSelf} onChange={e => setIsSelf(e.target.checked)} className="accent-indigo-600 w-4 h-4" />
          This is about me (my own birthday or anniversary)
        </label>
        {!isSelf && (
          <Field label={<>Person <span className="text-gray-300 dark:text-gray-500">(optional)</span></>}>
            <input className={inputCls} value={personName} onChange={e => setPersonName(e.target.value)} maxLength={100} />
          </Field>
        )}
        <div role="group" aria-label="Remind me">
          <span className={labelCls}>Remind me (on the phone app)</span>
          <Chips options={NOTIFY} value={notify} onChange={setNotify} />
        </div>
        <Field label={<>Note <span className="text-gray-300 dark:text-gray-500">(optional)</span></>}>
          <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} maxLength={300} />
        </Field>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3">
          {onDelete && <button type="button" onClick={onDelete} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-rose-500 border border-rose-200 dark:border-rose-500/30">Delete</button>}
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={saving} className={`flex-1 ${primaryBtn}`}>{saving ? 'Saving…' : editing ? 'Save' : 'Add'}</button>
        </div>
        {saving && <SlowSaveHint />}
      </form>
    </Modal>
  );
}
