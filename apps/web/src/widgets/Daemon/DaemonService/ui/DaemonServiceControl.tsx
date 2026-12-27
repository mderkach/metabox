import type { ParseKeys } from 'i18next';
import { CircleAlert, Info } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import {
  SERVICE_ACTION,
  SERVICE_STATUS,
  toConfirmedStatus,
  useServiceState,
  type ServiceErrorCode,
  type ServiceState,
} from '@entities/Daemon';
import { useServiceAction, useServiceActionPending } from '@features/Daemon/DaemonControl';
import { failureText } from '@shared/api';
import { cn } from '@shared/lib/utils';
import { Alert, AlertDescription, AlertTitle, Button, CARD_TITLE, Separator } from '@shared/ui';

import { DAEMON_SERVICE_NS } from '../i18n/DaemonService.namespace.generated';
import { useLastConfirmedService } from '../lib';
import { formatUptime } from '../lib/DaemonService.uptime';
import { DaemonServiceRestart } from './DaemonServiceRestart';
import { DaemonServiceStop } from './DaemonServiceStop';

const STATUS_LABEL = {
  running: 'status.running',
  stopped: 'status.stopped',
  failed: 'status.failed',
} as const satisfies Readonly<Record<ServiceState['status'], ParseKeys<typeof DAEMON_SERVICE_NS>>>;

const STATUS_TONE: Readonly<Record<ServiceState['status'], string>> = {
  running: 'bg-signal-ok',
  stopped: 'bg-signal-idle',
  failed: 'bg-signal-bad',
};

/** Why the state is substituted, in the user's words: a new daemon code is a compile error here. */
const REASON_KEY: Readonly<Record<ServiceErrorCode, ParseKeys<typeof DAEMON_SERVICE_NS>>> = {
  service_state_unread: 'reason.service_state_unread',
};

/**
 * The sing-box service state and its commands.
 *
 * A stopped service is screen data, not a panel failure: the config editor
 * stays available, otherwise there would be no way to bring up a crashed sing-box.
 *
 * Commands are shown only when the process is owned by the daemon's service
 * (`managed`). A foreign process is not controlled by them: on the device routing
 * may be run by another package, and "Start" would bring up a second copy of sing-box
 * next to the running one.
 *
 * An unread state is not a stop. The block shows the last confirmed
 * state, and the reason as a neutral mark. "Restart"
 * and "Stop" stay if it is confirmed that the process is owned by the daemon's
 * service: a restart via procd also brings up a stopped service. "Start"
 * is not offered when the state is unknown — it would say that sing-box
 * is down. Without a confirmed state there are no commands: whose service runs the process
 * is unknown, and restarting our own with a foreign process would bring up a second copy.
 */
export function DaemonServiceControl({
  heading: Heading = 'h3',
  emphasizeRestart = false,
  showStatus = true,
  showRestart = true,
  compact = false,
}: {
  heading?: 'h2' | 'h3';
  emphasizeRestart?: boolean;
  showStatus?: boolean;
  showRestart?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation(DAEMON_SERVICE_NS);
  const service = useServiceState();
  const action = useServiceAction();
  const actionPending = useServiceActionPending();
  const shown = useLastConfirmedService(service.data);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const running = shown?.status === SERVICE_STATUS.Running;

  useLayoutEffect(
    function restoreStartFocus() {
      const button = startButton.current;
      if (!running || button === null) {
        return;
      }

      startButton.current = null;
      if (document.activeElement === button || document.activeElement === document.body) {
        headingRef.current?.focus();
      }
    },
    [running]
  );

  if (service.isLoadingError) {
    return (
      <Alert variant='destructive'>
        <CircleAlert />
        <AlertTitle>{t('unread')}</AlertTitle>
        <AlertDescription>{failureText(service.error) ?? service.error.message}</AlertDescription>
      </Alert>
    );
  }

  if (service.data === undefined) {
    return null;
  }

  const state = service.data;
  const known = toConfirmedStatus(state) !== null;
  const status = shown?.status ?? null;
  const managed = shown?.managed ?? false;

  return (
    <div className={cn('flex gap-3', compact ? 'flex-wrap items-center justify-between' : 'flex-col')}>
      <div className='flex flex-wrap items-baseline gap-x-2.5 gap-y-1'>
        <Heading
          ref={headingRef}
          tabIndex={-1}
          className={cn(
            '-mx-1 rounded-md px-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
            CARD_TITLE
          )}
        >
          {t('title')}
        </Heading>
        {showStatus && (
          <p className='flex items-center gap-1.5 self-center text-sm'>
            <span
              aria-hidden='true'
              className={cn('size-2 shrink-0 rounded-full', status === null ? 'bg-signal-idle' : STATUS_TONE[status])}
            />
            {t(status === null ? 'status.unknown' : STATUS_LABEL[status])}
          </p>
        )}
        {showStatus && running && !managed && (
          <span className='text-xs text-muted-foreground'>{t('status.foreign')}</span>
        )}
        {/* The daemon returns zero when the process age could not be determined. */}
        {known && state.managed && state.uptime > 0 && (
          <p className='text-xs text-muted-foreground tabular-nums'>
            {t('uptime.label', { value: formatUptime(t, state.uptime) })}
          </p>
        )}
      </div>

      {(managed || (known && !running)) && (
        <div className='flex flex-wrap items-center gap-2'>
          {managed && showRestart && (
            <DaemonServiceRestart
              disabled={actionPending}
              emphasize={emphasizeRestart}
              onConfirm={() => {
                action.mutate(SERVICE_ACTION.Restart);
              }}
            />
          )}
          {managed && (
            <>
              {/* Stop cuts off routing until a start, a restart only drops the
                  current connections. Two identical buttons in a row do not tell
                  these two actions apart. */}
              {showRestart && <Separator orientation='vertical' className='mx-0.5 h-5' />}
              <DaemonServiceStop
                disabled={actionPending}
                onConfirm={() => {
                  action.mutate(SERVICE_ACTION.Stop);
                }}
              />
            </>
          )}
          {known && !running && (
            <Button
              type='button'
              variant='outline'
              size='sm'
              className='aria-disabled:opacity-50'
              aria-busy={actionPending}
              disabled={actionPending}
              focusableWhenDisabled
              onClick={(event) => {
                startButton.current = document.activeElement === event.currentTarget ? event.currentTarget : null;
                action.mutate(SERVICE_ACTION.Start, {
                  onError: () => {
                    startButton.current = null;
                  },
                  onSuccess: (next) => {
                    const button = startButton.current;
                    startButton.current = null;
                    const focused = document.activeElement;
                    if (
                      button !== null &&
                      next.status === SERVICE_STATUS.Running &&
                      (focused === button || focused === document.body)
                    ) {
                      headingRef.current?.focus();
                    }
                  },
                });
              }}
            >
              {t('action.start')}
            </Button>
          )}
        </div>
      )}

      {state.lastErrorCode !== undefined && (
        <Alert className={cn(compact && 'basis-full')}>
          <Info />
          <AlertTitle>{t(REASON_KEY[state.lastErrorCode])}</AlertTitle>
          {state.lastError !== undefined && (
            <AlertDescription>
              <pre className='font-mono text-xs whitespace-pre-wrap'>{state.lastError}</pre>
            </AlertDescription>
          )}
        </Alert>
      )}

      {known && !running && state.lastError !== undefined && (
        <Alert variant='destructive' className={cn(compact && 'basis-full')}>
          <CircleAlert />
          <AlertTitle>{t('crashed')}</AlertTitle>
          <AlertDescription>
            <pre className='font-mono text-xs whitespace-pre-wrap'>{state.lastError}</pre>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
