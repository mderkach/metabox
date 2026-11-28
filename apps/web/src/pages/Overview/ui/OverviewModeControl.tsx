import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { useClashConfigs } from '@entities/Daemon';
import { DaemonModeSwitch } from '@features/Daemon/DaemonMode';
import { SHARED_NS } from '@shared/i18n';

export function OverviewModeControl({ triggerRef }: { triggerRef: RefObject<HTMLButtonElement | null> | undefined }) {
  const { t } = useTranslation(SHARED_NS);
  const clash = useClashConfigs();
  if ((clash.data?.modeList.length ?? 0) <= 1) return null;

  return (
    <div className='flex min-w-0 items-center gap-2 max-sm:basis-full max-sm:[&>button]:grow'>
      <span className='text-xs text-muted-foreground'>{t('clashMode.routing')}</span>
      <DaemonModeSwitch triggerRef={triggerRef} />
    </div>
  );
}
