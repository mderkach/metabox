import { CircleAlert, LoaderCircle, Unplug } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { useDaemonReachable, useDaemonStatus } from '@entities/Daemon';
import { useDaemonRestarting } from '@features/Daemon/DaemonControl';
import { API_FAILURE, ApiError } from '@shared/api';
import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import { Button } from '@shared/ui';

import { APP_NS } from '../i18n';

type BannerMessage = 'banner.restarting' | 'banner.unreachable' | 'banner.schema';

const BANNER_ICON = {
  'banner.restarting': LoaderCircle,
  'banner.unreachable': Unplug,
  'banner.schema': CircleAlert,
} as const satisfies Readonly<Record<BannerMessage, unknown>>;

/** A restart asked for from this tab is progress, not a failure: it is not painted as one. */
const BANNER_TONE: Readonly<Record<BannerMessage, { strip: string; text: string; icon: string }>> = {
  'banner.restarting': {
    strip: 'border-border bg-muted',
    text: 'text-foreground',
    icon: 'animate-spin text-muted-foreground motion-reduce:animate-none',
  },
  'banner.unreachable': { strip: 'border-destructive/20 bg-destructive/10', text: 'text-destructive', icon: '' },
  'banner.schema': { strip: 'border-destructive/20 bg-destructive/10', text: 'text-destructive', icon: '' },
};

/**
 * Shell-level banner for daemon unavailability, unreadable responses, or an active restart
 * (excludes stopped sing-box, which is a screen state). Sits in the content column so the sidebar stays usable.
 */
export function DaemonBanner() {
  const { t } = useTranslation(APP_NS);
  const status = useDaemonStatus();
  const reachable = useDaemonReachable();
  const restarting = useDaemonRestarting();
  const unreachable = status.error instanceof ApiError && status.error.kind === API_FAILURE.Unreachable;
  let message: BannerMessage = unreachable ? 'banner.unreachable' : 'banner.schema';

  if (restarting) {
    message = 'banner.restarting';
  }

  const Icon = BANNER_ICON[message];

  // Keep the live region mounted so the first failure inserts an announcement.
  return (
    <div role='status' className='shrink-0'>
      {!reachable && (
        <div className={cn('border-b px-4 py-2.5 sm:px-6', BANNER_TONE[message].strip)}>
          <div className={cn('flex min-h-7 items-center gap-2.5 text-sm', BANNER_TONE[message].text)}>
            <Icon className={cn('size-4 shrink-0', BANNER_TONE[message].icon)} />
            <p className='min-w-0 flex-1'>{t(message)}</p>
            {message !== 'banner.restarting' && (
              <Button
                variant='ghost'
                size='sm'
                disabled={status.isFetching}
                className='shrink-0 text-destructive hover:text-destructive'
                onClick={() => {
                  void status.refetch();
                }}
              >
                {t(status.isFetching ? 'source.retrying' : 'source.retry', { ns: SHARED_NS })}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
