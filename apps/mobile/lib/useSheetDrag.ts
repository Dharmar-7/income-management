import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder } from 'react-native';

const CLOSE_DISTANCE = 100; // px dragged down before letting go closes the sheet
const CLOSE_VELOCITY = 1.1; // …or a quick flick down

/**
 * Swipe-down-to-close for bottom sheets (no gesture library needed).
 *
 *   const drag = useSheetDrag(visible, guard.requestClose);
 *   <Animated.View style={[styles.sheet, drag.sheetStyle]}>
 *     <View {...drag.handlers}>  ← handle + header: the draggable area
 *
 * `onDismiss` returns whether the sheet actually closed; if it didn't (e.g. a
 * discard prompt is showing) the sheet springs back into place.
 */
export function useSheetDrag(visible: boolean, onDismiss: () => boolean | void) {
  const [y] = useState(() => new Animated.Value(0));
  const dismissRef = useRef(onDismiss);
  useEffect(() => { dismissRef.current = onDismiss; });

  // Each time the sheet opens it starts in place (it may have closed mid-drag).
  useEffect(() => {
    if (visible) y.setValue(0);
  }, [visible, y]);

  // The ref is only read inside the gesture callbacks, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [handlers] = useState(() => {
    const springBack = () =>
      Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 4, speed: 18 }).start();
    return PanResponder.create({
      // Taps (e.g. on ✕) still reach the buttons; only a downward drag is claimed.
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_e, g) => y.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > CLOSE_DISTANCE || (g.dy > 20 && g.vy > CLOSE_VELOCITY)) {
          const closed = dismissRef.current();
          if (closed === false) springBack();
        } else {
          springBack();
        }
      },
      onPanResponderTerminate: springBack,
    }).panHandlers;
  });

  const sheetStyle = { transform: [{ translateY: y }] };
  return { handlers, sheetStyle };
}
