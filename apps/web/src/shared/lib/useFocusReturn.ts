import { useEffect, useRef, type RefObject } from 'react';

/**
 * Moves focus to the returned ref on mount and restores focus to the opener on unmount
 * only if focus is still inside the panel, avoiding stealing focus from a newly opened panel.
 */
export function useFocusReturn<T extends HTMLElement>(fallbackFocus?: () => void): RefObject<T | null> {
  const ref = useRef<T>(null);
  // Kept across effect re-runs: Strict Mode mounts the effect twice, and the
  // second run would take the panel's own heading for where it was opened from.
  const openerRef = useRef<Element | null>(null);
  const fallbackRef = useRef(fallbackFocus);

  useEffect(
    function syncFallbackFocus() {
      fallbackRef.current = fallbackFocus;
    },
    [fallbackFocus]
  );

  useEffect(function focusOnOpen() {
    if (openerRef.current === null && document.activeElement !== null && document.activeElement !== document.body) {
      openerRef.current = document.activeElement;
    }

    const opener = openerRef.current;

    ref.current?.focus();

    return function returnFocus() {
      const lost = document.activeElement === null || document.activeElement === document.body;

      if (!lost) {
        return;
      }

      if (opener instanceof HTMLElement && opener !== document.body && document.contains(opener)) {
        opener.focus();
      } else {
        fallbackRef.current?.();
      }
    };
  }, []);

  return ref;
}
