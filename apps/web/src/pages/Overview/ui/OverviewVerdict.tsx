import { Link } from '@tanstack/react-router';
import { CircleCheck, CircleDashed, CircleX, TriangleAlert, type LucideIcon } from 'lucide-react';

import { cn } from '@shared/lib/utils';

import { VERDICT_TONE, type Verdict, type VerdictTone } from '../lib';

const VERDICT_VIEW: Readonly<Record<VerdictTone, { icon: LucideIcon; tone: string }>> = {
  [VERDICT_TONE.Ok]: { icon: CircleCheck, tone: 'text-signal-ok' },
  [VERDICT_TONE.Idle]: { icon: CircleDashed, tone: 'text-signal-idle' },
  [VERDICT_TONE.Warn]: { icon: TriangleAlert, tone: 'text-signal-warn' },
  [VERDICT_TONE.Bad]: { icon: CircleX, tone: 'text-signal-bad' },
};

export function OverviewVerdict({ verdict }: { verdict: Verdict }) {
  const view = VERDICT_VIEW[verdict.tone];

  return (
    <>
      <p
        role='status'
        className='inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full bg-muted px-2 py-1 text-xs font-medium'
      >
        <view.icon aria-hidden='true' className={cn('size-3.5 shrink-0', view.tone)} />
        <span className='min-w-0 wrap-anywhere'>{verdict.title}</span>
      </p>
      {verdict.action !== null && (
        <Link
          to={verdict.action.to}
          className='inline-flex max-w-full items-center rounded-sm py-1 text-xs font-medium wrap-anywhere underline underline-offset-3 hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'
        >
          {verdict.action.label}
        </Link>
      )}
      {verdict.tone !== VERDICT_TONE.Ok && verdict.hint !== '' && (
        <p className='order-last basis-full text-xs text-pretty text-muted-foreground'>{verdict.hint}</p>
      )}
    </>
  );
}
