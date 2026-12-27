import { useEffect, useRef, useState } from 'react';

import type { ConnectionRow } from '@entities/Connection';
import { REFRESH_INTERVAL } from '@widgets/ConnectionTable';

/**
 * Throttles displayed connection rows to `interval` at screen level (bypassed for `Live`),
 * leaving the store's 1 Hz history ring and overview summary unthrottled.
 */
export function useThrottledRows(rows: ConnectionRow[], interval: number): ConnectionRow[] {
  const latest = useRef(rows);
  const [shown, setShown] = useState(rows);

  useEffect(function keepLatestRows() {
    latest.current = rows;
  });

  useEffect(
    function startRefresh() {
      // The first set is shown at once: otherwise an interval change would
      // blank the list until the end of the first period.
      setShown(latest.current);

      if (interval === REFRESH_INTERVAL.Live) {
        return;
      }

      const timer = setInterval(function refreshRows() {
        setShown(latest.current);
      }, interval);

      return function stopRefresh() {
        clearInterval(timer);
      };
    },
    [interval]
  );

  return interval === REFRESH_INTERVAL.Live ? rows : shown;
}
