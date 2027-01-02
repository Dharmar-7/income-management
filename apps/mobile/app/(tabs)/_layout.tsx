import { Tabs } from 'expo-router';
import { View, Text } from 'react-native';
import VeloraLogoMobile from '@/components/VeloraLogoMobile';
import VeloraGem from '@/components/VeloraGem';
import GlowStripTabBar from '@/components/GlowStripTabBar';
import TabBackGuard from '@/components/TabBackGuard';
import IconButton from '@/components/IconButton';
import { useTheme } from '@/context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Routes on the bottom bar. Everything else is opened from the "More" menu (or a
// link) and gets a ‹ back arrow in the header.
const PRIMARY = new Set(['index', 'transactions', 'budgets', 'savings']);

export default function TabLayout() {
  const { theme: c } = useTheme();
  // The floating tab bar sits insets.bottom + 14 up and is ~66 tall; keep every
  // screen's content (and its + button) clear of it, with a little air.
  const insets = useSafeAreaInsets();
  const barSpace = Math.max(insets.bottom, 0) + 96;

  const bg = c.headerBg;

  return (
    <Tabs
      tabBar={(props) => (
        <>
          <TabBackGuard state={props.state} navigation={props.navigation} />
          <GlowStripTabBar {...props} />
        </>
      )}
      // Android back returns to the screen you came from (default jumps to Home).
      backBehavior="history"
      screenOptions={({ route, navigation }) => ({
        headerStyle: { backgroundColor: bg },
        headerShadowVisible: false,
        // Logo on Home only; every other screen shows its own title (small gem for brand).
        headerTitle: route.name === 'index'
          ? () => <VeloraLogoMobile size="md" />
          : ({ children }) => (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <VeloraGem size={18} />
                <Text
                  numberOfLines={1}
                  accessibilityRole="header"
                  style={{ fontSize: 18, fontWeight: '700', color: c.text, letterSpacing: -0.3 }}
                >
                  {children}
                </Text>
              </View>
            ),
        headerLeft: PRIMARY.has(route.name)
          ? undefined
          : () => (
              <IconButton
                icon="‹"
                label="Back"
                size={30}
                color={c.text}
                style={{ marginLeft: 4 }}
                textStyle={{ lineHeight: 32, marginTop: -2 }}
                onPress={() => {
                  // No history (opened from a notification / widget) → go Home.
                  if (navigation.canGoBack()) navigation.goBack();
                  else navigation.navigate('index');
                }}
              />
            ),
        // backgroundColor is REQUIRED here: the paddingBottom (clearance for the
        // floating tab bar) otherwise exposes React Navigation's default white scene
        // background — invisible in light mode, a glaring white band in dark mode.
        sceneStyle: { backgroundColor: c.bg, paddingBottom: barSpace },
      })}
    >
      <Tabs.Screen name="index"        options={{ title: 'Dashboard'    }} />
      <Tabs.Screen name="transactions" options={{ title: 'Transactions'  }} />
      <Tabs.Screen name="budgets"      options={{ title: 'Budgets'       }} />
      <Tabs.Screen name="savings"      options={{ title: 'Savings'       }} />
      <Tabs.Screen name="notes"        options={{ title: 'Notes'         }} />
      <Tabs.Screen name="reports"      options={{ title: 'Reports'       }} />
      <Tabs.Screen name="settings"     options={{ title: 'Settings'      }} />
      <Tabs.Screen name="import"       options={{ title: 'Import'        }} />
      <Tabs.Screen name="recurring"    options={{ title: 'Recurring'     }} />
      <Tabs.Screen name="loans"        options={{ title: 'Loans'         }} />
      <Tabs.Screen name="settlements"  options={{ title: 'Settlements'   }} />
      <Tabs.Screen name="calendar"     options={{ title: 'Calendar'      }} />
      <Tabs.Screen name="documents"    options={{ title: 'Documents'     }} />
      <Tabs.Screen name="habits"       options={{ title: 'Habits'        }} />
      <Tabs.Screen name="news"         options={{ title: 'News'          }} />
      <Tabs.Screen name="news-read"    options={{ title: 'Article'       }} />
      <Tabs.Screen name="jobs"         options={{ title: 'Jobs'          }} />
      <Tabs.Screen name="ats"          options={{ title: 'ATS Check'     }} />
      <Tabs.Screen name="safety-net"   options={{ title: 'Safety Net'    }} />
      <Tabs.Screen name="stock-check"  options={{ title: 'Stock Check'   }} />
      <Tabs.Screen name="coach"        options={{ title: 'Investment Coach' }} />
      <Tabs.Screen name="fund-check"   options={{ title: 'Fund Check'    }} />
      <Tabs.Screen name="invest"       options={{ title: 'Invest'        }} />
      <Tabs.Screen name="brain"        options={{ title: 'Velora Brain' }} />
      <Tabs.Screen name="guide"        options={{ title: 'Guide'         }} />
      <Tabs.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Tabs.Screen name="saved"        options={{ title: 'Saved'         }} />
      <Tabs.Screen name="watchlist"    options={{ title: 'Watchlist'     }} />
      <Tabs.Screen name="cleanup"      options={{ title: 'Fix names'     }} />
    </Tabs>
  );
}
