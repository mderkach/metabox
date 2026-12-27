import { useEffect } from 'react';

import { MS_IN_SECOND } from '../lib/time';
import type { PlotInstance } from './Plot';

/**
 * Continuously slides the uPlot time axis (`span` wide) per frame while data arrives once per second.
 * Lagging the right edge by `lag` lets new points enter smoothly instead of snapping the area tail.
 */
export function useFollowNow(chart: PlotInstance | null, span: number, lag: number, enabled: boolean) {
  useEffect(
    function followNow() {
      if (chart === null || !enabled) {
        return;
      }

      let frame = requestAnimationFrame(function shiftWindow() {
        const now = Date.now() / MS_IN_SECOND - lag;

        chart.setScale('x', { min: now - span, max: now });
        frame = requestAnimationFrame(shiftWindow);
      });

      return function stopFollowing() {
        cancelAnimationFrame(frame);
      };
    },
    [chart, span, lag, enabled]
  );
}
