import { useEffect, useRef } from 'react';

/**
 * Tracks the floating apply bar's height via ResizeObserver while visible or sliding out,
 * holding bottom padding until the slide finishes so screen content does not jump.
 */
export function useBarSpace(visible: boolean, onSpaceChange: (space: number) => void) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(
    function reportBarSpace() {
      const layer = ref.current;

      if (!visible || layer === null) {
        onSpaceChange(0);

        return;
      }

      const observer = new ResizeObserver(function measureBar() {
        onSpaceChange(layer.offsetHeight);
      });

      observer.observe(layer);

      return function stopMeasuringBar() {
        observer.disconnect();
      };
    },
    [visible, onSpaceChange]
  );

  return ref;
}
