import { useState } from 'react';
import {
  View, Text, TouchableOpacity, Modal, Pressable,
  StyleSheet,
} from 'react-native';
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

// The "More" menu, grouped into worlds so 10 items read as a few scannable
// sections instead of one flat pile. Titles are labels only — tapping an item
// still jumps straight to that screen (no intermediate hub).
const MORE_GROUPS = [
  {
    title: 'Money',
    items: [
      { label: 'Brain',       icon: '🧠', route: 'brain'       },
      { label: 'Safety Net',  icon: '🛟', route: 'safety-net' },
      { label: 'Recurring',   icon: '🔄', route: 'recurring'   },
      { label: 'Loans',       icon: '🏦', route: 'loans'       },
      { label: 'Settlements', icon: '🤝', route: 'settlements' },
      { label: 'Reports',     icon: '📊', route: 'reports'     },
      { label: 'Coach',       icon: '🧭', route: 'coach'       },
      { label: 'Stock Check', icon: '📈', route: 'stock-check' },
      { label: 'Import',      icon: '📥', route: 'import'      },
    ],
  },
  {
    title: 'Life',
    items: [
      { label: 'Habits',   icon: '🔥', route: 'habits'   },
      { label: 'Calendar', icon: '📅', route: 'calendar' },
      { label: 'News',     icon: '📰', route: 'news'      },
      { label: 'LeetCode', icon: '🧩', url: `${WEB_URL}/learn/leetcode-journey.html` },
    ],
  },
  {
    title: 'Vault',
    items: [
      { label: 'Saved',     icon: '🔖', route: 'saved'     },
      { label: 'Notes',     icon: '📝', route: 'notes'     },
      { label: 'Documents', icon: '🗂️', route: 'documents' },
    ],
  },
  {
    title: 'System',
    items: [
      { label: 'Watchlist', icon: '👀', route: 'watchlist' },
      { label: 'Guide',    icon: '📖', route: 'guide'    },
      { label: 'Alerts',   icon: '🔔', route: 'notifications' },
      { label: 'Settings', icon: '⚙️', route: 'settings' },
    ],
  },
];

// Shown only when the Job Finder is enabled in Settings (opt-in), inserted after "Life".
const CAREER_GROUP = {
  title: 'Career',
  items: [
    { label: 'Jobs', icon: '💼', route: 'jobs' },
    { label: 'ATS Check', icon: '🎯', route: 'ats' },
  ],
};

export default function GlowStripTabBar({ state, navigation }: BottomTabBarProps) {
  const [open, setOpen] = useState(false);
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
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setOpen(false)}>
          <View style={[s.popup, { bottom: bottom + 80 }, dark ? s.popupDark : s.popupLight]}>
            {groups.map(group => (
              <View key={group.title} style={s.psection}>
                <Text style={[s.psectionTitle, { color: dark ? 'rgba(255,255,255,0.5)' : '#9ca3af' }]}>
                  {group.title}
                </Text>
                <View style={s.pgrid}>
                  {group.items.map(item => (
                    <TouchableOpacity
                      key={item.label}
                      style={[
                        s.pitem,
                        dark ? s.pitemDark : s.pitemLight,
                        // A lone item stretches full width so it doesn't look stranded.
                        group.items.length === 1 && s.pitemFull,
                      ]}
                      onPress={() => {
                        setOpen(false);
                        if ('url' in item && item.url) {
                          WebBrowser.openBrowserAsync(item.url, {
                            toolbarColor: '#1a0f1f',
                            presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
                          }).catch(() => {});
                        } else if ('route' in item && item.route) jumpTo(item.route);
                      }}
                    >
                      <Text style={s.picon}>{item.icon}</Text>
                      <Text style={[s.plabel, { color: dark ? 'rgba(255,255,255,0.85)' : '#374151' }]}>
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}
          </View>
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
          <TouchableOpacity style={s.ti} onPress={() => { hSelect(); setOpen(o => !o); }} activeOpacity={0.7}>
            <View style={s.ic}>
              {(gemActive || open) && <View style={s.arc} pointerEvents="none" />}
              <View style={(gemActive || open) ? s.iconGrow : undefined}>
                <VeloraGem size={20} />
              </View>
              {/* Unseen "What's New" entries → a small badge to nudge a look at the Guide. */}
              {unseenCount > 0 && !open && <View style={s.newBadge} pointerEvents="none" />}
            </View>
            <View style={[s.dot, (gemActive || open) && s.dotActive]} />
            <Text style={[s.tabLabel, { color: (gemActive || open) ? '#6366f1' : dark ? 'rgba(255,255,255,0.75)' : '#52525b' }]}>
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
    <TouchableOpacity style={s.ti} onPress={onPress} activeOpacity={0.7}>
      <View style={s.ic}>
        {active && <View style={s.arc} pointerEvents="none" />}
        <Text style={[s.emoji, active && s.iconGrow]}>{icon}</Text>
      </View>
      <View style={[s.dot, active && s.dotActive]} />
      <Text style={[s.tabLabel, { color: active ? '#6366f1' : dark ? 'rgba(255,255,255,0.75)' : '#52525b' }]}>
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
    gap: 3,
    minWidth: 54,
  },
  ic: {
    // Fixed icon box keeps the touch target/layout identical across states.
    // NO overflow:hidden / borderRadius here — the active marker is the arc that
    // floats just ABOVE this box, and overflow:hidden would clip it away.
    width: 50, height: 32,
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
    fontSize: 9,
    fontWeight: '600',
    letterSpacing: 0.2,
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
  pitem: {
    width: '31%',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  pitemDark:  { backgroundColor: 'rgba(255,255,255,0.04)', borderColor: 'rgba(255,255,255,0.07)' },
  pitemLight: { backgroundColor: 'rgba(99,102,241,0.06)',  borderColor: 'rgba(99,102,241,0.12)'  },
  pitemFull:  { width: '100%' },
  picon:  { fontSize: 22 },
  plabel: { fontSize: 11, fontWeight: '700' },
});
