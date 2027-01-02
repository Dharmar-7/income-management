import { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity,
  ActivityIndicator, Platform,
  Modal, TextInput,
} from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-expo';
import * as DocumentPicker from 'expo-document-picker';
import Constants from 'expo-constants';
import { SafeAreaView } from 'react-native-safe-area-context';
import AppAlert from '@/components/AppAlert';
import StatementReviewSheet, { type ParsedRow, type CommitRow } from '@/components/StatementReviewSheet';
import SkippedStatementRows, { type SkippedRow } from '@/components/SkippedStatementRows';
import { useToast } from '@/context/ToastContext';
import { useTheme } from '@/context/ThemeContext';
import { runSmsSync, requestSmsPermission, undoSmsSync, type AtmEntry, type SmsSyncResult } from '@/lib/smsSync';
import { apiFetch, ApiError } from '@/lib/api';

const IS_EXPO_GO = Constants.executionEnvironment === 'storeClient';

type ImportStatus = 'idle' | 'uploading' | 'success' | 'error';
type SmsSyncStatus = 'idle' | 'requesting' | 'reading' | 'syncing' | 'done' | 'error';

interface ImportResult {
  message: string;
  imported: number;
  skipped: number;
  failed: number;
}


export default function ImportScreen() {
  const { theme: c } = useTheme();
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();

  // After anything writes new transactions, drop the stale caches so the
  // Transactions tab (and the dashboard/bank strip) show the fresh rows the next
  // time they're opened, instead of their 2-minute cached list.
  function refreshAfterImport() {
    qc.invalidateQueries({ queryKey: ['transactions'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['banks'] });
    qc.invalidateQueries({ queryKey: ['tx-history'] }); // Velora Brain's history
  }

  // ── Import state ─────────────────────────────────────────────────────────
  const [importStatus, setImportStatus] = useState<ImportStatus>('idle');
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // ── Bank statement (PDF/photo) state ───────────────────────────────────────
  const [stmtStatus, setStmtStatus] = useState<'idle' | 'parsing' | 'review' | 'committing' | 'success' | 'error'>('idle');
  const [stmtRows, setStmtRows] = useState<ParsedRow[]>([]);
  const [stmtCats, setStmtCats] = useState<{ id: string; name: string; icon: string }[]>([]);
  const [stmtResult, setStmtResult] = useState<ImportResult | null>(null);
  const [stmtError, setStmtError] = useState<string | null>(null);
  // Rows the server didn't import ("existed"), with why — so they can be checked
  // and added anyway. stmtBankId remembers the bank chosen for this import.
  const [stmtSkipped, setStmtSkipped] = useState<SkippedRow[]>([]);
  const [stmtSkippedKey, setStmtSkippedKey] = useState(0);
  const [stmtBankId, setStmtBankId] = useState<string | null>(null);
  const [stmtAdding, setStmtAdding] = useState(false);

  // Password-protected PDFs: remember the picked file so we can retry with a
  // password once the backend tells us the statement is encrypted.
  const [pendingFile, setPendingFile] = useState<{ uri: string; name: string; mime: string } | null>(null);
  const [pwPrompt, setPwPrompt] = useState(false);
  const [pwValue, setPwValue] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSubmitting, setPwSubmitting] = useState(false);

  // ── SMS sync state ────────────────────────────────────────────────────────
  const [smsStatus, setSmsStatus] = useState<SmsSyncStatus>('idle');
  const [smsResult, setSmsResult] = useState<SmsSyncResult | null>(null);
  const [smsError, setSmsError] = useState<string | null>(null);

  // ── Simple info alert ─────────────────────────────────────────────────────
  const [alertData, setAlertData] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    confirmDestructive?: boolean;
    onConfirm?: () => void;
  } | null>(null);

  // ── ATM withdrawal queue ──────────────────────────────────────────────────
  const [atmList, setAtmList] = useState<AtmEntry[]>([]);
  const [atmIdx, setAtmIdx] = useState(0);
  const [atmToken, setAtmToken] = useState('');

  const atmEntry = atmList.length > 0 && atmIdx < atmList.length ? atmList[atmIdx] : null;

  async function addAtmCash(atm: AtmEntry) {
    try {
      await apiFetch('/cash/add', atmToken, {
        method: 'POST',
        body: JSON.stringify({ amount: atm.amount, source: 'ATM', date: atm.date, note: 'ATM withdrawal (from SMS)' }),
      });
      qc.invalidateQueries({ queryKey: ['dashboard'] }); // cash balance feeds the dashboard
    } catch { /* silent — user can add manually */ }
  }

  async function handleSmsSync() {
    if (Platform.OS !== 'android') {
      setAlertData({ title: 'Android Only', message: 'SMS reading is only available on Android devices.' });
      return;
    }

    if (IS_EXPO_GO) {
      setAlertData({
        title: 'Development Build Required',
        message: 'SMS reading uses a native Android library that cannot run inside Expo Go.\n\nTo use this feature, install the development build of the app (.apk) on your device.',
      });
      return;
    }

    setSmsStatus('requesting');
    setSmsError(null);
    setSmsResult(null);

    if (!(await requestSmsPermission())) {
      setSmsStatus('error');
      setSmsError(
        'SMS permission is off. Go to Settings → Apps → Velora → Permissions → SMS → Allow.\n\n' +
        'If the switch is greyed out ("Restricted setting"), open App info → ⋮ → Allow restricted settings first.',
      );
      return;
    }

    try {
      setSmsStatus('syncing');
      const result = await runSmsSync(getToken);
      setSmsResult(result);
      setSmsStatus('done');
      refreshAfterImport();

      const token = await getToken();
      if (result.atmTransactions.length > 0 && token) {
        setAtmList(result.atmTransactions);
        setAtmIdx(0);
        setAtmToken(token);
      }
    } catch (err) {
      setSmsStatus('error');
      setSmsError(err instanceof Error ? err.message : 'Something went wrong.');
    }
  }

  async function handlePickFile() {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/json',
        copyToCacheDirectory: true,
      });

      if (result.canceled) return;

      const file = result.assets[0];
      if (!file) return;

      if (file.size && file.size > 50 * 1024 * 1024) {
        setImportError('File is too large. Maximum size is 50MB.');
        setImportStatus('error');
        return;
      }

      setImportStatus('uploading');
      setImportError(null);
      setImportResult(null);

      const token = await getToken();
      const formData = new FormData();
      formData.append('file', { uri: file.uri, name: file.name, type: 'application/json' } as unknown as Blob);

      const data = await apiFetch<ImportResult>('/import/takeout', token!, { method: 'POST', body: formData });
      setImportResult(data);
      setImportStatus('success');
      refreshAfterImport();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Something went wrong.');
      setImportStatus('error');
    }
  }

  // ── Bank statement: pick → parse → review ──────────────────────────────────
  async function handlePickStatement() {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*'],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      if (!file) return;

      if (file.size && file.size > 15 * 1024 * 1024) {
        setStmtError('File is too large. Maximum size is 15MB.');
        setStmtStatus('error');
        return;
      }

      const mime =
        file.mimeType ??
        (file.name?.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
      const picked = { uri: file.uri, name: file.name ?? 'statement', mime };

      setPendingFile(picked);
      setPwValue('');
      setPwError(null);
      setStmtError(null);
      setStmtResult(null);
      setStmtStatus('parsing');

      await runParseStatement(picked, undefined);
    } catch (err) {
      setPwPrompt(false);
      setStmtError(err instanceof Error ? err.message : 'Something went wrong.');
      setStmtStatus('error');
    }
  }

  // Shared parse call — used on first pick and on each password retry. Returns
  // rows for review, or opens the password prompt if the PDF is encrypted.
  async function runParseStatement(
    file: { uri: string; name: string; mime: string },
    password: string | undefined,
  ) {
    const token = await getToken();

    const formData = new FormData();
    formData.append('file', { uri: file.uri, name: file.name, type: file.mime } as unknown as Blob);
    if (password) formData.append('password', password);

    let data: { transactions: ParsedRow[] };
    try {
      data = await apiFetch('/import/statement/parse', token!, { method: 'POST', body: formData });
    } catch (e) {
      // 422 with needsPassword → ask the user for the PDF password and retry.
      const body = e instanceof ApiError && e.status === 422
        ? (e.body as { needsPassword?: boolean; code?: string; message?: string })
        : null;
      if (body?.needsPassword) {
        setPwError(body.code === 'PASSWORD_INCORRECT' ? (body.message ?? 'Incorrect password.') : null);
        setPwPrompt(true);
        setStmtStatus('idle'); // the prompt overlays; keep the card neutral behind it
        return;
      }
      throw e;
    }

    // Load categories for the review picker (only once).
    let cats = stmtCats;
    if (cats.length === 0) {
      cats = await apiFetch<typeof stmtCats>('/transactions/categories', token!).catch(() => []);
      setStmtCats(cats);
    }

    setStmtRows(data.transactions ?? []);
    setPwPrompt(false);
    setPwValue('');
    setPwError(null);
    setStmtStatus('review');
  }

  // User submitted the PDF password → retry the parse with it.
  async function submitPassword() {
    if (!pendingFile || !pwValue.trim() || pwSubmitting) return;
    setPwSubmitting(true);
    setPwError(null);
    try {
      await runParseStatement(pendingFile, pwValue.trim());
    } catch (err) {
      setPwPrompt(false);
      setStmtError(err instanceof Error ? err.message : 'Something went wrong.');
      setStmtStatus('error');
    } finally {
      setPwSubmitting(false);
    }
  }

  // ── Bank statement: commit the reviewed rows ───────────────────────────────
  async function handleCommitStatement(chosen: CommitRow[], bankId: string | null) {
    try {
      setStmtStatus('committing');
      const token = await getToken();
      const result = await apiFetch<ImportResult & { skippedRows?: SkippedRow[] }>('/import/statement/commit', token!, {
        method: 'POST',
        body: JSON.stringify({ transactions: chosen, bankId: bankId || undefined }),
      });
      setStmtResult(result);
      setStmtSkipped(result.skippedRows ?? []);
      setStmtSkippedKey(k => k + 1);
      setStmtBankId(bankId);
      setStmtStatus('success');
      refreshAfterImport();
    } catch (err) {
      setStmtError(err instanceof Error ? err.message : 'Something went wrong.');
      setStmtStatus('error');
    }
  }

  // "Add anyway" for skipped rows the user confirmed are real transactions.
  async function handleAddSkipped(rows: SkippedRow[]) {
    if (rows.length === 0) return;
    setStmtAdding(true);
    try {
      const token = await getToken();
      const added = await apiFetch<ImportResult>('/import/statement/commit', token!, {
        method: 'POST',
        body: JSON.stringify({
          transactions: rows.map(r => r.transaction),
          bankId: stmtBankId || undefined,
          force: true,
        }),
      });
      setStmtResult(prev => prev && {
        ...prev,
        imported: prev.imported + added.imported,
        skipped: Math.max(0, prev.skipped - added.imported),
        failed: prev.failed + added.failed,
      });
      if (added.failed === 0) {
        setStmtSkipped(prev => prev.filter(r => !rows.includes(r)));
        setStmtSkippedKey(k => k + 1);
      }
      refreshAfterImport();
      toast.show(
        added.failed === 0
          ? `Added ${added.imported} transaction${added.imported === 1 ? '' : 's'}`
          : `Added ${added.imported}, ${added.failed} failed`,
        { type: added.failed === 0 ? 'success' : 'error' },
      );
    } catch (err) {
      toast.show(err instanceof Error ? err.message : 'Could not add them', { type: 'error' });
    } finally {
      setStmtAdding(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['bottom']}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>

        {/* ── Google Takeout ──────────────────────────────────────────── */}
        <Text style={{ fontSize: 12, fontWeight: '600', color: c.textFaint, letterSpacing: 0.8, marginBottom: 8, marginLeft: 4 }}>
          IMPORT FROM GOOGLE PAY
        </Text>

        <View style={{ backgroundColor: c.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: c.cardBorder, marginBottom: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <Text style={{ fontSize: 28 }}>📂</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: c.text, fontSize: 15 }}>Google Takeout</Text>
              <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>Upload your Google Pay transaction history as JSON</Text>
            </View>
          </View>

          <View style={{ backgroundColor: c.inputBg, borderRadius: 12, padding: 12, marginBottom: 16 }}>
            <Text style={{ fontWeight: '600', color: c.text, fontSize: 12, marginBottom: 8 }}>How to export your Google Pay history</Text>
            {[
              'Go to takeout.google.com',
              'Tap "Deselect all", then select Google Pay',
              'Tap "Next step" → "Create export"',
              'Download the ZIP file from your email',
              'Extract and find the .json file inside',
              'Upload it below',
            ].map((step, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 8, marginBottom: 4 }}>
                <Text style={{ color: c.primary, fontSize: 12, fontWeight: '700', width: 16 }}>{i + 1}.</Text>
                <Text style={{ color: c.textMuted, fontSize: 12, flex: 1 }}>{step}</Text>
              </View>
            ))}
          </View>

          {importStatus === 'idle' && (
            <TouchableOpacity
              onPress={handlePickFile}
              style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: c.primary, borderRadius: 12, paddingVertical: 20, alignItems: 'center' }}
            >
              <Text style={{ fontSize: 28, marginBottom: 6 }}>📁</Text>
              <Text style={{ fontWeight: '600', color: c.primary, fontSize: 14 }}>Tap to select JSON file</Text>
            </TouchableOpacity>
          )}

          {importStatus === 'uploading' && (
            <View style={{ alignItems: 'center', paddingVertical: 24 }}>
              <ActivityIndicator color={c.primary} size="large" />
              <Text style={{ color: c.textMuted, fontSize: 13, marginTop: 12 }}>Importing transactions…</Text>
            </View>
          )}

          {importStatus === 'success' && importResult && (
            <View>
              <View style={{ alignItems: 'center', marginBottom: 16 }}>
                <Text style={{ fontSize: 36, marginBottom: 6 }}>✅</Text>
                <Text style={{ fontWeight: '800', color: c.text, fontSize: 16 }}>Import Complete!</Text>
                <Text style={{ color: c.textMuted, fontSize: 13, marginTop: 4 }}>{importResult.message}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
                <StatBadge value={importResult.imported} label="Imported" tone={c.successDeep} />
                <StatBadge value={importResult.skipped} label="Existed" tone={c.orange} />
                <StatBadge value={importResult.failed} label="Failed" tone={c.danger} />
              </View>
              <TouchableOpacity
                onPress={() => { setImportStatus('idle'); setImportResult(null); }}
                style={{ borderWidth: 1, borderColor: c.inputBorder, borderRadius: 100, paddingVertical: 12, alignItems: 'center' }}
              >
                <Text style={{ color: c.text, fontWeight: '600', fontSize: 14 }}>Import Another File</Text>
              </TouchableOpacity>
            </View>
          )}

          {importStatus === 'error' && (
            <View style={{ alignItems: 'center', paddingVertical: 16 }}>
              <Text style={{ fontSize: 32, marginBottom: 8 }}>❌</Text>
              <Text style={{ color: c.danger, fontSize: 13, marginBottom: 16, textAlign: 'center' }}>{importError}</Text>
              <TouchableOpacity
                onPress={() => { setImportStatus('idle'); setImportError(null); }}
                style={{ backgroundColor: c.primary, borderRadius: 100, paddingHorizontal: 24, paddingVertical: 10 }}
              >
                <Text style={{ color: c.onColor, fontWeight: '600' }}>Try Again</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* ── Bank Statement (PDF / Photo) ────────────────────────────── */}
        <Text style={{ fontSize: 12, fontWeight: '600', color: c.textFaint, letterSpacing: 0.8, marginBottom: 8, marginLeft: 4 }}>
          BANK STATEMENT (PDF / PHOTO)
        </Text>

        <View style={{ backgroundColor: c.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: c.cardBorder, marginBottom: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <Text style={{ fontSize: 28 }}>🧾</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: c.text, fontSize: 15 }}>Import Statement</Text>
              <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>Upload a bank statement PDF, or a photo/screenshot</Text>
            </View>
          </View>

          <View style={{ backgroundColor: c.inputBg, borderRadius: 12, padding: 12, marginBottom: 16, gap: 4 }}>
            <Text style={{ fontSize: 12, color: c.textMuted }}>📄 Text PDFs are read directly</Text>
            <Text style={{ fontSize: 12, color: c.textMuted }}>📷 Photos/screenshots are read on-server (free OCR)</Text>
            <Text style={{ fontSize: 12, color: c.textMuted }}>🔒 Password-protected PDF? We&apos;ll ask for the password</Text>
            <Text style={{ fontSize: 12, color: c.textMuted }}>✅ You review &amp; fix rows before anything is saved</Text>
          </View>

          {stmtStatus === 'idle' && (
            <TouchableOpacity
              onPress={handlePickStatement}
              style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: c.primary, borderRadius: 12, paddingVertical: 20, alignItems: 'center' }}
            >
              <Text style={{ fontSize: 28, marginBottom: 6 }}>🧾</Text>
              <Text style={{ fontWeight: '600', color: c.primary, fontSize: 14 }}>Tap to select PDF or photo</Text>
            </TouchableOpacity>
          )}

          {stmtStatus === 'parsing' && (
            <View style={{ alignItems: 'center', paddingVertical: 24 }}>
              <ActivityIndicator color={c.primary} size="large" />
              <Text style={{ color: c.textMuted, fontSize: 13, marginTop: 12, textAlign: 'center' }}>
                Reading your statement…{'\n'}Photos can take a few seconds.
              </Text>
            </View>
          )}

          {(stmtStatus === 'review' || stmtStatus === 'committing') && (
            <View style={{ alignItems: 'center', paddingVertical: 16 }}>
              <Text style={{ color: c.textMuted, fontSize: 13 }}>Review open…</Text>
            </View>
          )}

          {stmtStatus === 'success' && stmtResult && (
            <View>
              <View style={{ alignItems: 'center', marginBottom: 16 }}>
                <Text style={{ fontSize: 36, marginBottom: 6 }}>✅</Text>
                <Text style={{ fontWeight: '800', color: c.text, fontSize: 16 }}>Import Complete!</Text>
                <Text style={{ color: c.textMuted, fontSize: 13, marginTop: 4 }}>{stmtResult.message}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
                <StatBadge value={stmtResult.imported} label="Imported" tone={c.successDeep} />
                <StatBadge value={stmtResult.skipped} label="Existed" tone={c.orange} />
                <StatBadge value={stmtResult.failed} label="Failed" tone={c.danger} />
              </View>
              <SkippedStatementRows
                key={stmtSkippedKey}
                rows={stmtSkipped}
                adding={stmtAdding}
                onAdd={handleAddSkipped}
              />
              <TouchableOpacity
                onPress={() => { setStmtStatus('idle'); setStmtResult(null); setStmtRows([]); setPendingFile(null); setStmtSkipped([]); }}
                style={{ borderWidth: 1, borderColor: c.inputBorder, borderRadius: 100, paddingVertical: 12, alignItems: 'center' }}
              >
                <Text style={{ color: c.text, fontWeight: '600', fontSize: 14 }}>Import Another Statement</Text>
              </TouchableOpacity>
            </View>
          )}

          {stmtStatus === 'error' && (
            <View style={{ alignItems: 'center', paddingVertical: 16 }}>
              <Text style={{ fontSize: 32, marginBottom: 8 }}>❌</Text>
              <Text style={{ color: c.danger, fontSize: 13, marginBottom: 16, textAlign: 'center' }}>{stmtError}</Text>
              <TouchableOpacity
                onPress={() => { setStmtStatus('idle'); setStmtError(null); setPendingFile(null); }}
                style={{ backgroundColor: c.primary, borderRadius: 100, paddingHorizontal: 24, paddingVertical: 10 }}
              >
                <Text style={{ color: c.onColor, fontWeight: '600' }}>Try Again</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* ── Bank SMS Sync ───────────────────────────────────────────── */}
        <Text style={{ fontSize: 12, fontWeight: '600', color: c.textFaint, letterSpacing: 0.8, marginBottom: 8, marginLeft: 4 }}>
          BANK SMS SYNC
        </Text>

        <View style={{ backgroundColor: c.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: c.cardBorder, marginBottom: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <Text style={{ fontSize: 28 }}>💬</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: c.text, fontSize: 15 }}>Bank SMS Import</Text>
              <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>Import IOB, TMB and other bank transactions from SMS</Text>
            </View>
            {Platform.OS !== 'android' && (
              <View style={{ backgroundColor: c.warning + '26', borderWidth: 1, borderColor: c.warning + '66', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 100 }}>
                <Text style={{ fontSize: 11, color: c.text, fontWeight: '700' }}>ANDROID</Text>
              </View>
            )}
          </View>

          {Platform.OS !== 'android' ? (
            <View style={{ backgroundColor: c.warning + '1f', borderWidth: 1, borderColor: c.warning + '55', borderRadius: 12, padding: 12 }}>
              <Text style={{ fontSize: 12, color: c.text, textAlign: 'center' }}>
                SMS reading is only available on Android devices.
              </Text>
            </View>
          ) : (
            <>
              {IS_EXPO_GO && (
                <View style={{ backgroundColor: c.warning + '1f', borderRadius: 12, padding: 12, marginBottom: 16, borderWidth: 1, borderColor: c.warning + '66' }}>
                  <Text style={{ fontWeight: '700', color: c.text, fontSize: 13, marginBottom: 4 }}>⚠️ Requires Development Build</Text>
                  <Text style={{ color: c.textMuted, fontSize: 12, lineHeight: 18 }}>
                    You're running in Expo Go. SMS sync uses a native library that isn't available here.
                    Install the dev build (.apk) on your device to use this feature.
                  </Text>
                </View>
              )}

              <View style={{ backgroundColor: c.inputBg, borderRadius: 12, padding: 12, marginBottom: 16, gap: 4 }}>
                <Text style={{ fontSize: 12, color: c.textMuted }}>⚡ Runs automatically each time you open Velora (after the first sync)</Text>
                <Text style={{ fontSize: 12, color: c.textMuted }}>🔒 Only bank SMS leave your phone, never personal messages</Text>
                <Text style={{ fontSize: 12, color: c.textMuted }}>🛡️ Ignores OTPs, offers, loan ads and failed payments</Text>
                <Text style={{ fontSize: 12, color: c.textMuted }}>🏦 Tags IOB / TMB transactions to your bank</Text>
                <Text style={{ fontSize: 12, color: c.textMuted }}>🔄 Skips transactions already imported</Text>
                <Text style={{ fontSize: 12, color: c.textMuted }}>🏧 Prompts to add ATM cash to Cash in Hand</Text>
              </View>

              {smsStatus === 'idle' && (
                <TouchableOpacity
                  onPress={handleSmsSync}
                  style={{ backgroundColor: c.orange, borderRadius: 100, paddingVertical: 14, alignItems: 'center' }}
                >
                  <Text style={{ color: c.onColor, fontWeight: '700', fontSize: 14 }}>Sync Bank SMS</Text>
                </TouchableOpacity>
              )}

              {(smsStatus === 'requesting' || smsStatus === 'reading' || smsStatus === 'syncing') && (
                <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                  <ActivityIndicator color={c.orange} size="large" />
                  <Text style={{ color: c.textMuted, fontSize: 13, marginTop: 12 }}>
                    {smsStatus === 'requesting' && 'Requesting permission…'}
                    {smsStatus === 'reading' && 'Reading SMS inbox…'}
                    {smsStatus === 'syncing' && 'Reading bank SMS and importing…'}
                  </Text>
                </View>
              )}

              {smsStatus === 'done' && smsResult && (
                <View>
                  <View style={{ alignItems: 'center', marginBottom: 16 }}>
                    <Text style={{ fontSize: 36, marginBottom: 6 }}>✅</Text>
                    <Text style={{ fontWeight: '800', color: c.text, fontSize: 16 }}>Sync Complete!</Text>
                    {smsResult.atmTransactions.length > 0 && (
                      <Text style={{ color: c.orange, fontSize: 12, marginTop: 4, textAlign: 'center' }}>
                        {smsResult.atmTransactions.length} ATM withdrawal{smsResult.atmTransactions.length > 1 ? 's' : ''} detected
                      </Text>
                    )}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
                    <StatBadge value={smsResult.imported} label="Imported" tone={c.successDeep} />
                    <StatBadge value={smsResult.skipped} label="Existed" tone={c.orange} />
                    <StatBadge value={smsResult.failed} label="Failed" tone={c.danger} />
                  </View>
                  {smsResult.importedIds.length > 0 && (
                    <TouchableOpacity
                      onPress={() => setAlertData({
                        title: 'Undo this sync?',
                        message: `This removes the ${smsResult.importedIds.length} transaction${smsResult.importedIds.length === 1 ? '' : 's'} just added. The SMS stay in your inbox.`,
                        confirmLabel: 'Remove',
                        confirmDestructive: true,
                        onConfirm: async () => {
                          const removed = await undoSmsSync(getToken, smsResult.importedIds);
                          refreshAfterImport();
                          setSmsResult(r => r && { ...r, imported: r.imported - removed, importedIds: [] });
                          toast.show(`Removed ${removed} transaction${removed === 1 ? '' : 's'}`, { type: 'info' });
                        },
                      })}
                      style={{ borderWidth: 1, borderColor: c.danger, borderRadius: 100, paddingVertical: 12, alignItems: 'center', marginBottom: 8 }}
                    >
                      <Text style={{ color: c.danger, fontWeight: '600', fontSize: 14 }}>Undo this sync</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={() => { setSmsStatus('idle'); setSmsResult(null); }}
                    style={{ borderWidth: 1, borderColor: c.inputBorder, borderRadius: 100, paddingVertical: 12, alignItems: 'center' }}
                  >
                    <Text style={{ color: c.text, fontWeight: '600', fontSize: 14 }}>Sync Again</Text>
                  </TouchableOpacity>
                </View>
              )}

              {smsStatus === 'error' && (
                <View style={{ alignItems: 'center', paddingVertical: 8 }}>
                  <Text style={{ fontSize: 32, marginBottom: 8 }}>⚠️</Text>
                  <Text style={{ color: c.danger, fontSize: 13, marginBottom: 16, textAlign: 'center' }}>{smsError}</Text>
                  <TouchableOpacity
                    onPress={() => { setSmsStatus('idle'); setSmsError(null); }}
                    style={{ backgroundColor: c.orange, borderRadius: 100, paddingHorizontal: 24, paddingVertical: 10 }}
                  >
                    <Text style={{ color: c.onColor, fontWeight: '600' }}>Try Again</Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          )}
        </View>

      </ScrollView>

      {/* Statement review — pick which parsed rows to import */}
      <StatementReviewSheet
        visible={stmtStatus === 'review' || stmtStatus === 'committing'}
        rows={stmtRows}
        categories={stmtCats}
        committing={stmtStatus === 'committing'}
        onClose={() => { setStmtStatus('idle'); setStmtRows([]); }}
        onConfirm={handleCommitStatement}
      />

      {/* Info alert (Android Only / Expo Go guard) or a confirm (Undo sync) */}
      <AppAlert
        visible={!!alertData}
        title={alertData?.title ?? ''}
        message={alertData?.message ?? ''}
        confirmLabel={alertData?.confirmLabel}
        confirmDestructive={alertData?.confirmDestructive}
        onConfirm={alertData?.onConfirm}
        onClose={() => setAlertData(null)}
      />

      {/* ATM withdrawal prompts — shown one at a time after SMS sync */}
      {atmEntry && (
        <AppAlert
          visible
          icon="🏧"
          title="ATM Withdrawal Detected"
          message={`You withdrew ₹${atmEntry.amount.toLocaleString('en-IN')} on ${new Date(atmEntry.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.\nAdd this to Cash in Hand?`}
          confirmLabel="Add Cash"
          onClose={() => setAtmIdx(i => i + 1)}
          onConfirm={() => addAtmCash(atmEntry)}
        />
      )}

      {/* Password prompt for encrypted statement PDFs */}
      <Modal
        visible={pwPrompt}
        transparent
        animationType="fade"
        onRequestClose={() => { if (!pwSubmitting) { setPwPrompt(false); setStmtStatus('idle'); setPendingFile(null); } }}
      >
        <View style={{ flex: 1, backgroundColor: c.overlay, justifyContent: 'center', paddingHorizontal: 28 }}>
          <View style={{ backgroundColor: c.card, borderRadius: 20, padding: 20 }}>
            <Text style={{ fontSize: 34, textAlign: 'center', marginBottom: 6 }}>🔒</Text>
            <Text style={{ fontSize: 17, fontWeight: '800', color: c.text, textAlign: 'center' }}>
              Password-protected PDF
            </Text>
            <Text style={{ fontSize: 13, color: c.textMuted, textAlign: 'center', marginTop: 6, lineHeight: 18 }}>
              {pendingFile?.name ? `“${pendingFile.name}” is locked. ` : ''}Enter the password used to open this statement.
            </Text>

            <TextInput
              value={pwValue}
              onChangeText={setPwValue}
              placeholder="Statement password"
              placeholderTextColor={c.textFaint}
              secureTextEntry
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={submitPassword}
              style={{
                borderWidth: 1, borderColor: pwError ? c.danger : c.inputBorder, borderRadius: 12,
                paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, color: c.text, marginTop: 16,
              }}
            />
            {pwError ? <Text style={{ color: c.danger, fontSize: 12, marginTop: 6 }}>{pwError}</Text> : null}

            <Text style={{ fontSize: 11, color: c.textFaint, marginTop: 8, lineHeight: 15 }}>
              💡 Bank PDFs are often locked with your PAN, account number, or date of birth — check the email it came in.
            </Text>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
              <TouchableOpacity
                onPress={() => { setPwPrompt(false); setPwValue(''); setPwError(null); setStmtStatus('idle'); setPendingFile(null); }}
                disabled={pwSubmitting}
                style={{ flex: 1, borderWidth: 1, borderColor: c.inputBorder, borderRadius: 100, paddingVertical: 12, alignItems: 'center' }}
              >
                <Text style={{ color: c.text, fontWeight: '600', fontSize: 14 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submitPassword}
                disabled={pwSubmitting || !pwValue.trim()}
                style={{
                  flex: 1, backgroundColor: c.primary, borderRadius: 100, paddingVertical: 12, alignItems: 'center',
                  opacity: pwSubmitting || !pwValue.trim() ? 0.6 : 1,
                }}
              >
                {pwSubmitting
                  ? <ActivityIndicator color={c.onColor} />
                  : <Text style={{ color: c.onColor, fontWeight: '700', fontSize: 14 }}>Unlock</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// A tinted (not pastel) badge so it reads well in dark mode too: low-alpha
// fill + border of the tone, the number in the tone, the label in muted text.
function StatBadge({ value, label, tone }: { value: number; label: string; tone: string }) {
  const { theme: c } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: tone + '1f', borderWidth: 1, borderColor: tone + '40', borderRadius: 12, padding: 12, alignItems: 'center' }}>
      <Text style={{ fontWeight: '800', fontSize: 20, color: tone }}>{value}</Text>
      <Text style={{ fontSize: 12, color: c.textMuted, marginTop: 2, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}
