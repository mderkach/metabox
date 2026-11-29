import { RouteOff } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  SERVICE_STATUS,
  toConfirmedStatus,
  useClashConfigs,
  useDaemonReachable,
  useServiceState,
} from '@entities/Daemon';
import { SHARED_NS } from '@shared/i18n';
import { formatAge } from '@shared/lib/format';
import { MS_IN_MINUTE, MS_IN_SECOND, SECONDS_IN_MINUTE } from '@shared/lib/time';
import { Button } from '@shared/ui';

import { useAppliedConfigText, useClashModePending, useSetClashMode } from '../api';
import {
  DaemonModeState,
  DEFAULT_CLASH_MODE,
  focusModeTrigger,
  hasClashModeRules,
  resolveDefaultClashMode,
  toClashModeEffect,
} from '../model';
import { toClashModeLabel } from './DaemonMode.labels';

interface HeldBanner {
  mode: string;
  defaultMode: string;
  description: string;
  restoreLabel: string;
  sinceLabel: string | null;
}

/**
 * Shell strip shown on every screen while the active routing mode differs from
 * the configured default (`experimental.clash_api.default_mode`, else `Rule`).
 */
function DaemonModeBannerProto() {
  const { t } = useTranslation(SHARED_NS);
  const reachable = useDaemonReachable();
  const service = useServiceState();
  const clash = useClashConfigs();
  const setMode = useSetClashMode();
  const modePending = useClashModePending();
  const switchedMode = DaemonModeState.use.switchedMode();
  const switchedAt = DaemonModeState.use.switchedAt();
  const [restoringFrom, setRestoringFrom] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const coreRunning =
    reachable && service.data !== undefined && toConfirmedStatus(service.data) === SERVICE_STATUS.Running;
  const hasMultipleModes = (clash.data?.modeList.length ?? 0) > 1;
  const configText = useAppliedConfigText(coreRunning && hasMultipleModes);
  const mode = restoringFrom ?? clash.data?.mode ?? null;
  const defaultMode =
    coreRunning &&
    clash.data !== undefined &&
    hasMultipleModes &&
    configText !== undefined &&
    hasClashModeRules(configText)
      ? resolveDefaultClashMode(configText, clash.data.modeList)
      : null;

  const visible =
    defaultMode !== null &&
    mode !== null &&
    configText !== undefined &&
    mode.toLowerCase() !== defaultMode.toLowerCase() &&
    (!modePending || restoringFrom !== null);

  const trackSince =
    visible && switchedMode !== null && switchedAt !== null && switchedMode.toLowerCase() === mode.toLowerCase();

  useEffect(
    function tickModeElapsed() {
      if (!trackSince) return undefined;

      const timer = setInterval(function updateModeElapsed() {
        setNow(Date.now());
      }, MS_IN_MINUTE);

      return function stopModeElapsed() {
        clearInterval(timer);
      };
    },
    [trackSince]
  );

  let current: HeldBanner | null = null;

  if (visible) {
    const effect = toClashModeEffect(configText, mode);
    const modeLabel = toClashModeLabel(t, mode, configText);
    let description = t('clashMode.banner.override', { mode: modeLabel });

    if (effect.kind === 'direct') description = t('clashMode.banner.direct');
    else if (effect.kind === 'conditional') description = t('clashMode.banner.conditional', { mode });
    else if (effect.kind === 'via') description = t('clashMode.banner.via', { mode, outbound: effect.outbound });

    let sinceLabel: string | null = null;
    if (trackSince) {
      const elapsedSeconds = Math.max(0, Math.floor((now - switchedAt) / MS_IN_SECOND));
      sinceLabel =
        elapsedSeconds < SECONDS_IN_MINUTE
          ? t('clashMode.banner.switchedNow')
          : t('clashMode.banner.switchedAgo', { age: formatAge(elapsedSeconds) });
    }

    const restoreLabel =
      defaultMode.toLowerCase() === DEFAULT_CLASH_MODE.toLowerCase()
        ? t('clashMode.banner.restoreRules')
        : t('clashMode.banner.restore', { mode: defaultMode });

    current = { mode, defaultMode, description, restoreLabel, sinceLabel };
  }

  return (
    <div role='status' className='shrink-0'>
      {current !== null && (
        <div data-slot='panel-notice' className='border-b border-signal-warn/40 bg-signal-warn/10 px-4 py-2 sm:px-6'>
          <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-2'>
            <p className='flex min-w-0 flex-1 items-start gap-2 text-sm font-medium wrap-anywhere'>
              <RouteOff aria-hidden='true' className='mt-0.5 size-4 shrink-0 text-signal-warn' />
              <span className='min-w-0'>
                <span>{current.description}</span>
                {current.sinceLabel !== null && (
                  <>
                    {' '}
                    <span className='font-normal whitespace-nowrap text-foreground/75'>· {current.sinceLabel}</span>
                  </>
                )}
              </span>
            </p>
            <Button
              type='button'
              variant='outline'
              size='default'
              className='shrink-0 bg-background/80 hover:bg-background max-sm:min-h-11 max-sm:w-full'
              aria-disabled={modePending}
              aria-busy={modePending}
              onClick={(event) => {
                if (restoringFrom !== null || modePending) return;

                const button = event.currentTarget;
                const targetDefault = current.defaultMode;
                setRestoringFrom(current.mode);
                setMode.mutate(
                  { mode: targetDefault },
                  {
                    onSuccess: () => {
                      if (document.activeElement === button && !focusModeTrigger()) {
                        const heading = document.querySelector<HTMLElement>('#content h1[tabindex]');
                        (heading ?? document.getElementById('content'))?.focus();
                      }
                    },
                    onSettled: () => {
                      setRestoringFrom(null);
                    },
                  }
                );
              }}
            >
              {current.restoreLabel}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export const DaemonModeBanner = memo(DaemonModeBannerProto);
