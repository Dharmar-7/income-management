'use client';

import { useState } from 'react';
import { Modal, inputCls, labelCls, primaryBtn } from '@/components/ui';
import { matchingNames, type CleanupGroup, type FixBody } from '@income/core/cleanup';

export interface FixTarget {
  group: CleanupGroup;
  ids?: string[];          // only these entries (shared labels like "UPI Payment")
  upiIds?: string[];       // UPI IDs among the chosen entries
}

interface Props {
  target: FixTarget;
  categories: { id: string; name: string; icon: string }[];
  allGroups: CleanupGroup[];
  onClose: () => void;
  onSave: (body: FixBody) => Promise<void>;
}

const chip = 'px-3 py-1.5 rounded-full text-sm border transition-colors';
const chipOn = 'border-indigo-500 bg-indigo-50 text-indigo-700 font-semibold dark:bg-indigo-500/15 dark:text-indigo-200';
const chipOff = 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700';

// Rename and/or re-categorise every entry with one name (or the chosen ones).
// Mounted fresh for each group, so the form always starts clean.
export default function FixNameModal({ target, categories, allGroups, onClose, onSave }: Props) {
  const group = target.group;
  const scoped = !!target.ids?.length;
  const upiIds = scoped ? target.upiIds ?? [] : group.upiIds;

  // A UPI ID or shared label isn't a name worth editing, so the box starts empty.
  const [name, setName] = useState(group.kind === 'ok' ? group.merchant : '');
  const [categoryId, setCategoryId] = useState<string | null>(null); // null = keep as is
  const [remember, setRemember] = useState(true);
  const [saving, setSaving] = useState(false);

  const trimmed = name.trim();
  const renaming = trimmed.length > 0 && trimmed !== group.merchant;
  const canSave = (renaming || !!categoryId) && !saving;
  // Remembering works by UPI ID, or by the name itself for a real name.
  const canRemember = upiIds.length > 0 || (group.kind === 'ok' && !scoped);
  const rememberLabel = upiIds.length
    ? `Use this for future bank SMS from ${upiIds[0]}${upiIds.length > 1 ? ` (+${upiIds.length - 1})` : ''}`
    : `Use this for future bank SMS named “${group.merchant}”`;

  const matches = renaming ? matchingNames(allGroups, trimmed, group.merchant) : [];
  const suggested = group.suggestedCategoryId ? categories.find(x => x.id === group.suggestedCategoryId) : undefined;
  const ordered = suggested ? [suggested, ...categories.filter(x => x.id !== suggested.id)] : categories;
  const count = scoped ? target.ids!.length : group.count;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      await onSave({
        merchant: group.merchant,
        ...(renaming ? { newName: trimmed } : {}),
        ...(categoryId ? { categoryId } : {}),
        ...(canRemember && remember ? { remember: true } : {}),
        ...(scoped ? { ids: target.ids } : {}),
      });
    } catch {
      // The page already showed what went wrong; keep the form open.
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Fix “${group.merchant}”`}
      subtitle={`${count} entr${count === 1 ? 'y' : 'ies'} will change${scoped ? '' : ' — every entry with this name'}`}
      onClose={onClose}
      wide
    >
      <div>
        <label className={labelCls} htmlFor="fix-name">Name</label>
        <input
          id="fix-name"
          className={inputCls}
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Who is this? e.g. Tea shop, Ravi (rent)"
          maxLength={200}
          autoFocus
        />
        {matches.length > 0 && (
          <div className="mt-2">
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-1.5">Same as one you already have? Click to merge:</p>
            <div className="flex flex-wrap gap-2">
              {matches.map(m => (
                <button
                  key={m.merchant}
                  type="button"
                  onClick={() => setName(m.merchant)}
                  className="px-3 py-1 rounded-full text-sm border border-indigo-400 text-indigo-600 dark:text-indigo-300 font-medium hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
                >
                  {m.merchant} · {m.count}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div>
        <p className={labelCls}>Category</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
          <button
            type="button"
            aria-pressed={categoryId === null}
            onClick={() => setCategoryId(null)}
            className={`${chip} ${categoryId === null ? chipOn : chipOff}`}
          >
            Keep as is
          </button>
          {ordered.map(cat => {
            const on = categoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={on}
                onClick={() => setCategoryId(on ? null : cat.id)}
                className={`${chip} ${on ? chipOn : chipOff}`}
              >
                {cat.id === suggested?.id ? '✨ ' : ''}{cat.icon} {cat.name}
              </button>
            );
          })}
        </div>
      </div>

      {canRemember && (
        <label className="flex items-start gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={remember}
            onChange={e => setRemember(e.target.checked)}
            className="mt-0.5 accent-indigo-600"
          />
          <span>
            <span className="font-medium text-gray-800 dark:text-gray-100">{rememberLabel}</span>
            <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              New SMS get this name and category automatically.
            </span>
          </span>
        </label>
      )}

      <button type="button" onClick={save} disabled={!canSave} className={`w-full ${primaryBtn}`}>
        {saving ? 'Fixing…' : renaming || categoryId ? `Fix ${count} entr${count === 1 ? 'y' : 'ies'}` : 'Type a name or pick a category'}
      </button>
    </Modal>
  );
}
