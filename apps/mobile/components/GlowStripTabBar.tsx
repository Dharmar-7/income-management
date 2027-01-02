import { useEffect, useMemo, useState } from 'react';
import {
  View, Text, TouchableOpacity, Modal, Pressable, ScrollView, TextInput,
  StyleSheet, useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import VeloraGem from '@/components/VeloraGem';
import { useTheme } from '@/context/ThemeContext';
import { useJobFinder } from '@/lib/useJobFinder';
import { useEmergencyMode } from '@/lib/useEmergencyMode';
import { useGuideSeen } from '@/lib/appGuide';
import { hSelect } from '@/lib/haptics';
import * as WebBrowser from 'expo-web-browser';

// Pages that live on the website and open in the in-app browser (no native screen).
const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL ?? 'https://velora-personal-assistant.vercel.app';

const MAIN = ['index', 'transactions', 'budgets', 'savings'] as const;
type MainRoute = (typeof MAIN)[number];

const ICONS: Record<MainRoute, string> = {
  index: '🏠',
  transactions: '💳',
  budgets: '🎯',
  savings: '💰',
};

const LABELS: Record<MainRoute, string> = {
  index: 'Home',
  transactions: 'Txns',
  budgets: 'Budgets',
  savings: 'Savings',
};

// The "More" menu, grouped into worlds so the items read as a few scannable
// sections instead of one flat pile. Titles are labels only — tapping an item
// still jumps straight to that screen. The sheet scrolls, has a search box
// (label + keywords) and a "Recent" row of the last few places opened.
type MoreItem = { label: string; icon: string; route?: string; url?: string; keywords?: string };
type MoreGroup = { title: string; items: MoreItem[] };

const RECENT_KEY = 'velora-more-recent';
const RECENT_MAX = 4;

const MORE_GROUPS: MoreGroup[] = [
  {
    title: 'Money',
    items: [
      { label: 'Brain',       icon: '🧠', route: 'brain',       keywords: 'ask insights planner tax' },
      { label: 'Invest',      icon: '💹', route: 'invest',      keywords: 'coach stock shares fund mutual etf sip index nav' },
      { label: 'Safety Net',  icon: '🛟', route: 'safety-net',  keywords: 'emergency runway job loss' },
      { label: 'Recurring',   icon: '🔄', route: 'recurring',   keywords: 'bills subscription emi' },
      { label: 'Loans',       icon: '🏦', route: 'loans',       keywords: 'emi debt borrow lend' },
      { label: 'Settlements', icon: '🤝', route: 'settlements', keywords: 'split friends owe' },
      { label: 'Reports',     icon: '📊', route: 'reports',     keywords: 'charts summary month' },
      { label: 'Import',      icon: '📥', route: 'import',      keywords: 'statement pdf sms bank' },
    ],
  },
  {
    title: 'Life',
    items: [
      { label: 'Habits',   icon: '🔥', route: 'habits',   keywords: 'streak archive' },
      { label: 'Calendar', icon: '📅', route: 'calendar', keywords: 'events reminders' },
      { label: 'News',     icon: '📰', route: 'news',     keywords: 'articles headlines' },
      { label: 'LeetCode', icon: '🧩', url: `${WEB_URL}/learn/leetcode-journey.html`, keywords: 'dsa study code' },
    ],
  },
  {
    title: 'Vault',
    items: [
      { label: 'Saved',     icon: '🔖', route: 'saved',     keywords: 'bookmarks' },
      { label: 'Notes',     icon: '📝', route: 'notes',     keywords: 'lock' },
      { label: 'Documents', icon: '🗂️', route: 'documents', keywords: 'files upload' },
    ],
  },
  {
    title: 'System',
    items: [
      { label: 'Watchlist', icon: '👀', route: 'watchlist',     keywords: 'companies topics follow' },
      { label: 'Guide',    icon: '📖', route: 'guide',         keywords: 'help whats new changelog' },
      { label: 'Alerts',   icon: '🔔', route: 'notifications', keywords: 'notifications push quiet' },
      { label: 'Settings', icon: '⚙️', route: 'settings',      keywords: 'theme dark light profile' },
    ],
  },
];

// Shown only when the Job Finder is enabled in Settings (opt-in), inserted after "Life".
const CAREER_GROUP: MoreGroup = {
  title: 'Career',
  items: [
    { label: 'Jobs', icon: '💼', route: 'jobs', keywords: 'work career apply' },
    { label: 'ATS Check', icon: '🎯', route: 'ats', keywords: 'resume cv' },
  ],
};

export default function GlowStripTabBar({ state, navigation }: BottomTabBarProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  const { height: screenH } = useWindowDimensions();
  const { scheme } = useTheme();
  const dark = scheme === 'dark';
  const insets = useSafeAreaInsets();

  const active = state.routes[state.index]?.name;
  const { enabled: jobsEnabled } = useJobFinder();
  const { enabled: emergencyEnabled } = useEmergencyMode();
  const { unseenCount } = useGuideSeen(); // > 0 → a "new" dot on the More gem

  // Safety Net only appears in the menu once Emergency Mode is turned on.
  const scoped = emergencyEnabled
    ? MORE_GROUPS
    : MORE_GROUPS.map(g =>
        g.title === 'Money' ? { ...g, items: g.items.filter(i => i.route !== 'safety-net') } : g,
      );

  // Insert the opt-in "Career" group after Money + Life when enabled.
  const groups = jobsEnabled
    ? [...scoped.slice(0, 2), CAREER_GROUP, ...scoped.slice(2)]
    : scoped;

  useEffect(() => {
    AsyncStorage.getItem(RECENT_KEY)
      .then(v => { if (v) setRecent(JSON.parse(v)); })
      .catch(() => {});
  }, []);

  const allItems = groups.flatMap(g => g.items.map(i => ({ ...i, group: g.title })));
  // Only recents that are still in the menu (e.g. Jobs turned off since).
  const recentItems = recent
    .map(label => allItems.find(i => i.label === label))
    .filter((i): i is (typeof allItems)[number] => !!i);
  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () => (q ? allItems.filter(i => `${i.label} ${i.keywords ?? ''} ${i.group}`.toLowerCase().includes(q)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q, jobsEnabled, emergencyEnabled],
  );

  function closeMenu() {
    setOpen(false);
    setQuery('');
  }

  function openItem(item: MoreItem) {
    closeMenu();
    const next = [item.label, ...recent.filter(l => l !== item.label)].slice(0, RECENT_MAX);
    setRecent(next);
    AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {});
    if (item.url) {
      WebBrowser.openBrowserAsync(item.url, {
        toolbarColor: '#1a0f1f',
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      }).catch(() => {});
    } else if (item.route) jumpTo(item.route);
  }

  const renderGrid = (items: MoreItem[]) => (
    <View style={s.pgrid}>
      {items.map(item => (
        <TouchableOpacity
          key={item.label}
          style={[s.pitem, dark ? s.pitemDark : s.pitemLight]}
          onPress={() => openItem(item)}
          accessibilityLabel={item.label}
        >
          <Text style={s.picon}>{item.icon}</Text>
          <Text
            style={[s.plabel, { color: dark ? 'rgba(255,255,255,0.85)' : '#374151' }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {item.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  const sectionTitle = (t: string) => (
    <Text style={[s.psectionTitle, { color: dark ? 'rgba(255,255,255,0.5)' : '#9ca3af' }]}>{t}</Text>
  );

  function jumpTo(name: string) {
    const target = state.routes.find(r => r.name === name);
    if (!target) return;
    hSelect();
    const ev = navigation.emit({ type: 'tabPress', target: target.key, canPreventDefault: true });
    if (!ev.defaultPrevented) {
      navigation.dispatch({ type: 'JUMP_TO', payload: { name } });
    }
  }

  const gemActive = !MAIN.includes(active as MainRoute);
  const bottom = Math.max(insets.bottom, 0) + 14;

  return (
    <>
      {/* ── more popup ── */}
      <Modal visible={open} transparent animationType="fade" onRequestClose={closeMenu}>
        <Pressable style={s.overlay} onPress={closeMenu}>
          <Pressable
            onPress={() => {}}
            style={[s.popup, { bottom: bottom + 80, maxHeight: screenH * 0.72 }, dark ? s.popupDark : s.popupLight]}
          >
            <TextInput
              style={[
                s.search,
                dark
                  ? { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.1)', color: '#fff' }
                  : { backgroundColor: 'rgba(0,0,0,0.04)', borderColor: 'rgba(0,0,0,0.08)', color: '#111827' },
              ]}
              placeholder="🔎  Search — e.g. fund, loans, habits"
              placeholderTextColor={dark ? 'rgba(255,255,255,0.4)' : '#9ca3af'}
              value={query}
              onChangeText={setQuery}
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={() => { if (matches[0]) openItem(matches[0]); }}
              accessibilityLabel="Search the menu"
            />
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {q ? (
                matches.length ? renderGrid(matches) : (
                  <Text style={[s.pempty, { color: dark ? 'rgba(255,255,255,0.5)' : '#9ca3af' }]}>Nothing matches “{query.trim()}”.</Text>
                )
              ) : (
                <>
                  {recentItems.length > 0 && (
                    <View style={s.psection}>
                      {sectionTitle('Recent')}
                      {renderGrid(recentItems)}
                    </View>
                  )}
                  {groups.map(group => (
                    <View key={group.title} style={s.psection}>
                      {sectionTitle(group.title)}
                      {renderGrid(group.items)}
                    </View>
                  ))}
                </>
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ── floating strip ── */}
      <View style={[s.wrap, { bottom }]} pointerEvents="box-none">
        <BlurView
          intensity={dark ? 85 : 90}
          tint={dark ? 'dark' : 'light'}
          style={[s.strip, { borderColor: dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)' }]}
        >
          <TabItem icon={ICONS.index}        label={LABELS.index}        active={active === 'index'}        dark={dark} onPress={() => jumpTo('index')} />
          <TabItem icon={ICONS.transactions} label={LABELS.transactions} active={active === 'transactions'} dark={dark} onPress={() => jumpTo('transactions')} />

          {/* Crystal gem — centre tab */}
          <TouchableOpacity
            style={s.ti}
            onPress={() => { hSelect(); setOpen(o => !o); }}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityLabel={unseenCount > 0 ? 'More, new updates' : 'More'}
            accessibilityState={{ selected: gemActive, expanded: open }}
          >
            <View style={s.ic}>
              {(gemActive || open) && <View style={s.arc} pointerEvents="none" />}
              <View style={(gemActive || open) ? s.iconGrow : undefined}>
                <VeloraGem size={20} />
              </View>
              {/* Unseen "What's New" entries → a small badge to nudge a look at the Guide. */}
              {unseenCount > 0 && !open && <View style={s.newBadge} pointerEvents="none" />}
            </View>
            <View style={[s.dot, (gemActive || open) && s.dotActive]} />
            <Text numberOfLines={1} style={[s.tabLabel, { color: (gemActive || open) ? '#6366f1' : dark ? 'rgba(255,255,255,0.75)' : '#52525b' }]}>
              More
            </Text>
          </TouchableOpacity>

          <TabItem icon={ICONS.budgets}  label={LABELS.budgets}  active={active === 'budgets'}  dark={dark} onPress={() => jumpTo('budgets')} />
          <TabItem icon={ICONS.savings}  label={LABELS.savings}  active={active === 'savings'}  dark={dark} onPress={() => jumpTo('savings')} />
        </BlurView>
      </View>
    </>
  );
}

function TabItem({
  icon, label, active, dark, onPress,
}: { icon: string; label: string; active: boolean; dark: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={s.ti}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="tab"
      accessibilityLabel={label === 'Txns' ? 'Transactions' : label}
      accessibilityState={{ selected: active }}
    >
      <View style={s.ic}>
        {active && <View style={s.arc} pointerEvents="none" />}
        <Text style={[s.emoji, active && s.iconGrow]}>{icon}</Text>
      </View>
      <View style={[s.dot, active && s.dotActive]} />
      <Text numberOfLines={1} style={[s.tabLabel, { color: active ? '#6366f1' : dark ? 'rgba(255,255,255,0.75)' : '#52525b' }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 16, right: 16,
  },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderRadius: 50,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 12,
  },
  ti: {
    alignItems: 'center',
    gap: 2,
    minWidth: 54,
  },
  ic: {
    // Fixed icon box keeps the touch target/layout identical across states.
    // NO overflow:hidden / borderRadius here — the active marker is the arc that
    // floats just ABOVE this box, and overflow:hidden would clip it away.
    width: 50, height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Active marker: a thin indigo arc curving over the icon. A View with only its
  // top border + big top-corner radii renders as a curved line — the "curve"
  // look. Conditionally MOUNTED so toggling it never shifts layout.
  //
  // CRUCIAL: no shadow / no elevation. On Android, elevation on an otherwise
  // transparent view is painted as a rectangular grey smudge behind it — THAT
  // was the "rectangle" that kept appearing. A flat colored curve has no such
  // artifact, so the indicator stays a clean arc on every tab.
  arc: {
    position: 'absolute',
    top: -3,
    alignSelf: 'center',
    width: 26,
    height: 9,
    borderTopWidth: 3,
    borderTopLeftRadius: 13,
    borderTopRightRadius: 13,
    borderTopColor: '#6366f1',
  },
  iconGrow: { transform: [{ scale: 1.12 }] },
  newBadge: {
    position: 'absolute', top: -1, right: 6,
    width: 9, height: 9, borderRadius: 5,
    backgroundColor: '#f43f5e',
    borderWidth: 1.5, borderColor: '#fff',
  },
  emoji: { fontSize: 18 },
  dot: {
    width: 4, height: 4,
    borderRadius: 2,
    backgroundColor: 'transparent',
  },
  dotActive: {
    backgroundColor: '#6366f1',
    shadowColor: '#6366f1',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.75,
    shadowRadius: 3,
    elevation: 4,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.1,
  },

  /* popup */
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
  },
  popup: {
    position: 'absolute',
    left: 16, right: 16,
    borderRadius: 18,
    padding: 10,
    borderWidth: 1,
  },
  popupDark: {
    backgroundColor: 'rgba(7,7,20,0.97)',
    borderColor: 'rgba(255,255,255,0.09)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.55,
    shadowRadius: 16,
    elevation: 16,
  },
  popupLight: {
    backgroundColor: 'rgba(255,255,255,0.97)',
    borderColor: 'rgba(0,0,0,0.08)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 16,
  },
  psection: {
    marginBottom: 8,
  },
  psectionTitle: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 6,
    marginLeft: 4,
  },
  pgrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  // 4 across: compact tiles so every section fits without a long scroll.
  pitem: {
    width: '23%',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 9,
    paddingHorizontal: 2,
    borderRadius: 12,
    borderWidth: 1,
  },
  pitemDark:  { backgroundColor: 'rgba(255,255,255,0.04)', borderColor: 'rgba(255,255,255,0.07)' },
  pitemLight: { backgroundColor: 'rgba(99,102,241,0.06)',  borderColor: 'rgba(99,102,241,0.12)'  },
  picon:  { fontSize: 20 },
  plabel: { fontSize: 10.5, fontWeight: '700' },
  search: {
    borderWidth: 1, borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 9,
    fontSize: 14, marginBottom: 10,
  },
  pempty: { fontSize: 13, textAlign: 'center', paddingVertical: 18 },
});
