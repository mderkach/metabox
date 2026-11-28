import { LATENCY_CEILING_MS } from '@entities/Proxy';
import { cn } from '@shared/lib/utils';

const PERCENT = 100;

export function OverviewOutboundLatencyMeter({
  delay,
  usual,
  warning,
}: {
  delay: number;
  usual: number;
  warning: boolean;
}) {
  const scale = Math.max(LATENCY_CEILING_MS, delay, usual);

  return (
    <div aria-hidden='true' className='relative h-1.5 rounded-full bg-meter-track'>
      <span className='block h-full rounded-full bg-signal-ok/35' style={{ width: `${(usual / scale) * PERCENT}%` }} />
      <span
        className={cn('absolute inset-y-[-0.125rem] border-s-2', warning ? 'border-signal-warn' : 'border-foreground')}
        style={{ insetInlineStart: `${(delay / scale) * PERCENT}%` }}
      />
    </div>
  );
}
