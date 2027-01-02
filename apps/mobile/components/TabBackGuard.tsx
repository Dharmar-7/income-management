import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';

/**
 * Android back on a screen with nowhere to go back to — e.g. Loans opened
 * straight from a notification or widget — would close the app. Go to the
 * Dashboard instead. On the Dashboard itself, back still leaves the app as usual.
 *
 * Registered ONCE (state read through a ref): Android runs back listeners
 * newest-first, so screens' own handlers (Transactions select mode, the news
 * reader) registered later still get first say. Sheets are <Modal>s and
 * handle back themselves before this ever runs.
 */
export default function TabBackGuard({ state, navigation }: Pick<BottomTabBarProps, 'state' | 'navigation'>) {
  const latest = useRef({ state, navigation });
  useEffect(() => { latest.current = { state, navigation }; });

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const { state: s, navigation: nav } = latest.current;
      const current = s.routes[s.index]?.name;
      if (current === 'index' || nav.canGoBack()) return false; // normal back
      nav.navigate('index');
      return true;
    });
    return () => sub.remove();
  }, []);

  return null;
}
