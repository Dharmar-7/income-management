import { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, BackHandler, Platform,
  ActivityIndicator, KeyboardAvoidingView, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@clerk/clerk-expo';
import { useQueryClient } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiFetch } from '@/lib/api';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import type { Theme } from '@/lib/theme';
import { hSelect, hSuccess, hError } from '@/lib/haptics';
import { useDiscardGuard } from '@/lib/useDiscardGuard';
import IconButton from '@/components/IconButton';
import { refreshWidgets } from '@/widgets/refresh';

// The Notes widget's ＋ opens this: a small "new note" card with the keyboard
// already up. Android widgets can't hold a text box, so this is the quickest
// way in — Save drops you straight back on the home screen (no app screens in
// between). If saving fails (no signal), the text is kept as a draft and comes
// back next time, so nothing typed is ever lost.

const DRAFT_KEY = 'velora-quick-note-draft';
const COLORS: { key: string; hex: string; label: string }[] = [
  { key: 'white', hex: '#ffffff', label: 'White' },
  { key: 'yellow', hex: '#fef9c3', label: 'Yellow' },
  { key: 'green', hex: '#dcfce7', label: 'Green' },
  { key: 'blue', hex: '#dbeafe', label: 'Blue' },
  { key: 'pink', hex: '#fce7f3', label: 'Pink' },
  { key: 'purple', hex: '#f3e8ff', label: 'Purple' },
];
// Notes are light "paper" in both themes, so the text on them is dark ink.
const INK = '#1f2937';
const INK_FAINT = '#9ca3af';

function withTimeout<T>(p: Promise<T>, ms: number) {
  return Promise.race([p, new Promise<void>(r => setTimeout(r, ms))]);
}

export default function QuickNoteScreen() {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const router = useRouter();
  const { isLoaded, getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();

  const [text, setText] = useState('');
  const [color, setColor] = useState('yellow');
  const [saving, setSaving] = useState(false);
  const input = useRef<TextInput>(null);

  // Bring back an unsaved draft from last time.
  useEffect(() => {
    AsyncStorage.getItem(DRAFT_KEY).then(raw => {
      if (!raw) return;
      try {
        const d = JSON.parse(raw) as { text?: string; color?: string };
        if (d.text) setText(t => t || d.text!);
        if (d.color) setColor(d.color);
      } catch { /* ignore a bad draft */ }
    }).catch(() => {});
  }, []);

  // Back to wherever they were — the home screen when opened from the widget.
  function leave() {
    if (Platform.OS === 'android') BackHandler.exitApp();
    else if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }

  const dirty = text.trim().length > 0 && !saving;
  const guard = useDiscardGuard(dirty, () => {
    AsyncStorage.removeItem(DRAFT_KEY).catch(() => {});
    leave();
  });

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { guard.requestClose(); return true; });
    return () => sub.remove();
  }, [guard]);

  async function save() {
    const content = text.trim();
    if (!content || saving || !isLoaded) return;
    setSaving(true);
    try {
      const token = await getToken();
      if (!token) throw new Error('Please sign in again.');
      await apiFetch('/notes', token, { method: 'POST', body: JSON.stringify({ content, color }) });
      await AsyncStorage.removeItem(DRAFT_KEY).catch(() => {});
      hSuccess();
      qc.invalidateQueries({ queryKey: ['notes'] });
      qc.invalidateQueries({ queryKey: ['note-tags'] });
      // Put the new note on the widget before going back to the home screen.
      await withTimeout(refreshWidgets(getToken, { force: ['notes'] }), 4000);
      leave();
    } catch (e) {
      hError();
      await AsyncStorage.setItem(DRAFT_KEY, JSON.stringify({ text, color })).catch(() => {});
      toast.show(
        `Couldn’t save${e instanceof Error && e.message ? `: ${e.message}` : ''}. Your note is kept — try again.`,
        { type: 'error' },
      );
      setSaving(false);
    }
  }

  const paper = COLORS.find(x => x.key === color)?.hex ?? '#ffffff';
  const canSave = text.trim().length > 0 && isLoaded && !saving;

  return (
    <KeyboardAvoidingView
      style={[styles.root, { paddingTop: insets.top + 12 }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Tapping the dim area outside the card = close (asks first if there's text). */}
      <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={guard.requestClose} accessibilityLabel="Close" />

      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">📝 New note</Text>
          <IconButton icon="✕" label="Close" onPress={guard.requestClose} />
        </View>

        <TextInput
          ref={input}
          value={text}
          onChangeText={setText}
          placeholder="Write something…"
          placeholderTextColor={INK_FAINT}
          multiline
          autoFocus
          textAlignVertical="top"
          accessibilityLabel="Note text"
          style={[styles.input, { backgroundColor: paper, maxHeight: height * 0.4 }]}
        />

        <View style={styles.colors} accessibilityRole="radiogroup" accessibilityLabel="Note colour">
          {COLORS.map(x => (
            <TouchableOpacity
              key={x.key}
              onPress={() => { hSelect(); setColor(x.key); input.current?.focus(); }}
              accessibilityRole="radio"
              accessibilityState={{ selected: color === x.key }}
              accessibilityLabel={x.label}
              hitSlop={6}
              style={[styles.dot, { backgroundColor: x.hex }, color === x.key && styles.dotOn]}
            />
          ))}
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            onPress={() => router.replace('/(tabs)/notes')}
            accessibilityRole="link"
            style={styles.linkBtn}
          >
            <Text style={styles.link}>All notes ›</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={save}
            disabled={!canSave}
            accessibilityRole="button"
            accessibilityLabel="Save note"
            style={[styles.save, !canSave && styles.saveOff]}
          >
            {saving ? <ActivityIndicator color={c.onColor} /> : <Text style={styles.saveText}>Save</Text>}
          </TouchableOpacity>
        </View>
      </View>
      {guard.discardAlert}
    </KeyboardAvoidingView>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 14 },
  card: {
    backgroundColor: c.card, borderRadius: 20, padding: 14, gap: 12,
    borderWidth: 1, borderColor: c.cardBorder,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 10,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: -6 },
  title: { fontSize: 17, fontWeight: '700', color: c.text },
  input: {
    minHeight: 130, borderRadius: 14, padding: 12, fontSize: 16, lineHeight: 22, color: INK,
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)',
  },
  colors: { flexDirection: 'row', gap: 12, paddingHorizontal: 2 },
  dot: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(0,0,0,0.15)' },
  dotOn: { borderWidth: 3, borderColor: c.primary },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  linkBtn: { minHeight: 44, justifyContent: 'center', paddingRight: 12 },
  link: { color: c.primary, fontWeight: '700', fontSize: 14 },
  save: { backgroundColor: c.primary, borderRadius: 12, minWidth: 110, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  saveOff: { opacity: 0.45 },
  saveText: { color: c.onColor, fontWeight: '700', fontSize: 16 },
});
