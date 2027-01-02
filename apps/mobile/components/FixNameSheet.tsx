import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { hSelect } from '@/lib/haptics';
import IconButton from '@/components/IconButton';
import { useSheetDrag } from '@/lib/useSheetDrag';
import type { Theme } from '@/lib/theme';
import { matchingNames, type CleanupGroup, type FixBody } from '@/lib/cleanup';

export interface FixTarget {
  group: CleanupGroup;
  ids?: string[];          // only these entries (shared labels like "UPI Payment")
  upiIds?: string[];       // UPI IDs among the chosen entries
}

interface Props {
  target: FixTarget | null;
  categories: { id: string; name: string; icon: string }[];
  allGroups: CleanupGroup[];
  onClose: () => void;
  onSave: (body: FixBody) => Promise<void>;
}

// Rename and/or re-categorise every entry with one name (or the chosen ones).
export default function FixNameSheet({ target, categories, allGroups, onClose, onSave }: Props) {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const drag = useSheetDrag(true, onClose); // mounted only while open
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();

  const group = target?.group;
  const scoped = !!target?.ids?.length;
  const upiIds = scoped ? target?.upiIds ?? [] : group?.upiIds ?? [];

  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null); // null = keep as is
  const [remember, setRemember] = useState(true);
  const [saving, setSaving] = useState(false);

  // Fresh form each time a group is opened. A UPI ID or shared label isn't a
  // name worth editing, so the box starts empty for those.
  useEffect(() => {
    if (!group) return;
    setName(group.kind === 'ok' ? group.merchant : '');
    setCategoryId(null);
    setRemember(true);
    setSaving(false);
  }, [group, target?.ids]);

  if (!group) return null;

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
  const count = scoped ? target!.ids!.length : group.count;

  async function save() {
    if (!canSave || !group) return;
    setSaving(true);
    try {
      await onSave({
        merchant: group.merchant,
        ...(renaming ? { newName: trimmed } : {}),
        ...(categoryId ? { categoryId } : {}),
        ...(canRemember && remember ? { remember: true } : {}),
        ...(scoped ? { ids: target!.ids } : {}),
      });
    } catch {
      // The screen already showed what went wrong; keep the form open.
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <Animated.View style={[styles.sheet, {
          paddingBottom: keyboardHeight > 0 ? 16 : Math.max(insets.bottom, 24),
          marginBottom: keyboardHeight,
        }, drag.sheetStyle]}>
          <View {...drag.handlers}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title} numberOfLines={1}>Fix “{group.merchant}”</Text>
              <Text style={styles.sub}>
                {count} entr{count === 1 ? 'y' : 'ies'} will change{scoped ? '' : ' — every entry with this name'}
              </Text>
            </View>
            <IconButton icon="✕" label="Close" onPress={onClose} color={c.textFaint} style={{ marginRight: -10 }} />
          </View>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={styles.label}>Name</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Who is this? e.g. Tea shop, Ravi (rent)"
              placeholderTextColor={c.textFaint}
              style={styles.input}
              maxLength={200}
              autoCapitalize="words"
            />
            {matches.length > 0 && (
              <View style={styles.matchWrap}>
                <Text style={styles.matchHint}>Same as one you already have? Tap to merge:</Text>
                <View style={styles.chipWrap}>
                  {matches.map(m => (
                    <TouchableOpacity key={m.merchant} style={styles.matchChip} onPress={() => { hSelect(); setName(m.merchant); }}>
                      <Text style={styles.matchChipText}>{m.merchant} · {m.count}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            <Text style={[styles.label, { marginTop: 16 }]}>Category</Text>
            <View style={styles.chipWrap}>
              <TouchableOpacity
                style={[styles.chip, categoryId === null && styles.chipActive]}
                onPress={() => { hSelect(); setCategoryId(null); }}
                accessibilityState={{ selected: categoryId === null }}
              >
                <Text style={[styles.chipText, categoryId === null && styles.chipTextActive]}>Keep as is</Text>
              </TouchableOpacity>
              {ordered.map(cat => {
                const on = categoryId === cat.id;
                return (
                  <TouchableOpacity
                    key={cat.id}
                    style={[styles.chip, on && styles.chipActive]}
                    onPress={() => { hSelect(); setCategoryId(on ? null : cat.id); }}
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.chipText, on && styles.chipTextActive]}>
                      {cat.id === suggested?.id ? '✨ ' : ''}{cat.icon} {cat.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {canRemember && (
              <TouchableOpacity
                style={styles.rememberRow}
                onPress={() => { hSelect(); setRemember(r => !r); }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: remember }}
              >
                <View style={[styles.checkbox, remember && { backgroundColor: c.primary, borderColor: c.primary }]}>
                  {remember && <Text style={styles.checkMark}>✓</Text>}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rememberText}>{rememberLabel}</Text>
                  <Text style={styles.rememberHint}>New SMS get this name and category automatically.</Text>
                </View>
              </TouchableOpacity>
            )}
          </ScrollView>

          <TouchableOpacity
            style={[styles.saveBtn, !canSave && styles.saveBtnOff]}
            onPress={save}
            disabled={!canSave}
            accessibilityRole="button"
          >
            {saving
              ? <ActivityIndicator color={c.onColor} />
              : <Text style={styles.saveText}>{canSave ? `Fix ${count} entr${count === 1 ? 'y' : 'ies'}` : 'Type a name or pick a category'}</Text>}
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Modal>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  modalRoot: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: c.overlay },
  sheet: {
    backgroundColor: c.card, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 20, paddingTop: 12, maxHeight: '88%',
  },
  handle: { width: 40, height: 4, backgroundColor: c.inputBorder, borderRadius: 2, alignSelf: 'center', marginBottom: 14 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 16 },
  title: { fontSize: 18, fontWeight: '700', color: c.text },
  sub: { fontSize: 12.5, color: c.textMuted, marginTop: 3 },
  label: { fontSize: 12, fontWeight: '600', color: c.textMuted, marginBottom: 6 },
  input: {
    borderWidth: 1, borderColor: c.inputBorder, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 15, color: c.text, backgroundColor: c.inputBg,
  },
  matchWrap: { marginTop: 8 },
  matchHint: { fontSize: 11.5, color: c.textMuted, marginBottom: 6 },
  matchChip: {
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999,
    borderWidth: 1, borderColor: c.primary, backgroundColor: c.chipBg,
  },
  matchChipText: { fontSize: 12.5, color: c.primary, fontWeight: '600' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999,
    borderWidth: 1, borderColor: c.chipBorder, backgroundColor: c.chipBg,
  },
  chipActive: { backgroundColor: c.primary, borderColor: c.primary },
  chipText: { fontSize: 13, color: c.text },
  chipTextActive: { color: c.onColor, fontWeight: '700' },
  rememberRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 18 },
  checkbox: {
    width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: c.textFaint,
    alignItems: 'center', justifyContent: 'center', marginTop: 1,
  },
  checkMark: { color: c.onColor, fontSize: 12, fontWeight: '800' },
  rememberText: { fontSize: 13, fontWeight: '600', color: c.text },
  rememberHint: { fontSize: 11.5, color: c.textMuted, marginTop: 2, lineHeight: 16 },
  saveBtn: {
    backgroundColor: c.primary, borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 16,
  },
  saveBtnOff: { opacity: 0.45 },
  saveText: { color: c.onColor, fontSize: 15, fontWeight: '700' },
});
