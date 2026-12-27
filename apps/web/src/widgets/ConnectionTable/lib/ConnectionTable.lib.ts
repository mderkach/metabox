import { useEffect, useState } from 'react';

import { MS_IN_SECOND } from '@shared/lib/time';

/** 1 Hz clock for the duration column so memoized virtualized rows update elapsed time even when byte counters are idle. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(function startClock() {
    const timer = setInterval(function tick() {
      setNow(Date.now());
    }, MS_IN_SECOND);

    return function stopClock() {
      clearInterval(timer);
    };
  }, []);

  return now;
}
