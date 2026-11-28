import { RouteOff } from 'lucide-react';
import { memo, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { findValue } from '@entities/Config';
import { SERVICE_STATUS, toConfirmedStatus, useClashConfigs, useServiceState } from '@entities/Daemon';
import { useClashModePending, useSetClashMode } from '@features/Daemon/DaemonMode';
import { SHARED_NS } from '@shared/i18n';
import { Button, Card } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { toOverviewModeEffect } from '../model/Overview.mode';

const FALLBACK_MODE = 'Rule';

function OverviewModeBannerProto({
  configText,
  active,
  modeTriggerRef,
}: {
  configText: string | undefined;
  active: boolean;
  modeTriggerRef?: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const clash = useClashConfigs();
  const setMode = useSetClashMode();
  const modePending = useClashModePending();
  const service = useServiceState();
  const [restoringFrom, setRestoringFrom] = useState<string | null>(null);

  if (
    !active ||
    configText === undefined ||
    service.data?.managed !== true ||
    toConfirmedStatus(service.data) !== SERVICE_STATUS.Running ||
    clash.data === undefined ||
    clash.data.modeList.length <= 1 ||
    (modePending && restoringFrom === null)
  ) {
    return null;
  }

  const { modeList } = clash.data;
  const mode = restoringFrom ?? clash.data.mode;
  const configured = findValue(configText, ['experimental', 'clash_api', 'default_mode']);
  if (configured !== undefined && typeof configured !== 'string') return null;

  const expectedDefault = configured === '' ? FALLBACK_MODE : (configured ?? FALLBACK_MODE);
  const defaultMode = modeList.find((candidate) => candidate.toLowerCase() === expectedDefault.toLowerCase());

  if (defaultMode === undefined || mode.toLowerCase() === defaultMode.toLowerCase()) {
    return null;
  }

  const effect = toOverviewModeEffect(configText, mode);
  const modeLabel = mode.toLowerCase() === 'global' ? t('clashMode.global', { ns: SHARED_NS }) : mode;
  let description = t('modeBanner.override', { mode: modeLabel });

  if (effect.kind === 'direct') description = t('modeBanner.direct');
  else if (effect.kind === 'conditional') description = t('modeBanner.conditional', { mode: modeLabel });
  else if (effect.kind === 'via') description = t('modeBanner.via', { mode: modeLabel, outbound: effect.outbound });

  return (
    <Card className='flex-row flex-wrap items-center justify-between gap-3 border border-signal-warn/50 bg-signal-warn/10 p-3 sm:px-4'>
      <p role='status' className='flex min-w-0 items-start gap-2 text-sm font-medium wrap-anywhere'>
        <RouteOff aria-hidden className='size-4 shrink-0 text-signal-warn' />
        {description}
      </p>
      <Button
        type='button'
        size='sm'
        className='max-sm:w-full'
        aria-disabled={modePending}
        aria-busy={modePending}
        onClick={(event) => {
          if (restoringFrom !== null || modePending) return;

          const button = event.currentTarget;
          setRestoringFrom(mode);
          setMode.mutate(defaultMode, {
            onSuccess: () => {
              if (document.activeElement === button) modeTriggerRef?.current?.focus();
            },
            onSettled: () => {
              setRestoringFrom(null);
            },
          });
        }}
      >
        {defaultMode.toLowerCase() === FALLBACK_MODE.toLowerCase()
          ? t('modeBanner.restoreRules')
          : t('modeBanner.restore', { mode: defaultMode })}
      </Button>
    </Card>
  );
}

export const OverviewModeBanner = memo(OverviewModeBannerProto);
