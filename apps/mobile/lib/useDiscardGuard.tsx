import { useCallback, useEffect, useRef, useState } from 'react';
import AppAlert from '@/components/AppAlert';
import { hWarn } from '@/lib/haptics';

/**
 * Stops a half-filled form from vanishing on a stray backdrop tap, Android back,
 * ✕ or swipe-down. Returns `requestClose` (use it for every "close" path) and an
 * alert element to render next to the sheet's <Modal>.
 *
 *   const guard = useDiscardGuard(dirty, onClose);
 *   <Modal onRequestClose={guard.requestClose}> … </Modal>
 *   {guard.discardAlert}
 *
 * When nothing changed, `requestClose` closes straight away and returns true.
 * When the form is dirty it asks "Discard changes?" and returns false (the swipe
 * gesture uses that to spring the sheet back).
 */
export function useDiscardGuard(dirty: boolean, onClose: () => void) {
  const [asking, setAsking] = useState(false);
  // Latest values without re-creating requestClose on every keystroke.
  const dirtyRef = useRef(dirty);
  const closeRef = useRef(onClose);
  useEffect(() => {
    dirtyRef.current = dirty;
    closeRef.current = onClose;
  });

  const requestClose = useCallback((): boolean => {
    if (!dirtyRef.current) {
      closeRef.current();
      return true;
    }
    hWarn();
    setAsking(true);
    return false;
  }, []);

  const discardAlert = (
    <AppAlert
      visible={asking}
      icon="✏️"
      title="Discard changes?"
      message="What you've typed will be lost."
      confirmLabel="Discard"
      confirmDestructive
      cancelLabel="Keep editing"
      onClose={() => setAsking(false)}
      onConfirm={() => closeRef.current()}
    />
  );

  return { requestClose, discardAlert };
}
