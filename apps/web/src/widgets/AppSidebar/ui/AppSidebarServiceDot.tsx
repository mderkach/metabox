import { useTranslation } from 'react-i18next';

import { type ServiceStatus } from '@entities/Daemon';
import { cn } from '@shared/lib/utils';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@shared/ui';

import { APP_SIDEBAR_NS } from '../i18n/AppSidebar.namespace.generated';
import { SERVICE_LABEL, SERVICE_TONE } from './AppSidebarService';

export function AppSidebarServiceDot({
  status,
  version,
  collapsed,
}: {
  status: ServiceStatus | null;
  version: string | null;
  collapsed: boolean;
}) {
  const { t } = useTranslation(APP_SIDEBAR_NS);
  const label = t(status === null ? 'service.unknown' : SERVICE_LABEL[status]);
  const tooltip = collapsed && version !== null ? t('service.withVersion', { status: label, version }) : label;
  const tone = status === null ? 'bg-signal-idle' : SERVICE_TONE[status];

  if (collapsed) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type='button'
                title={tooltip}
                aria-label={tooltip}
                className='flex size-8 items-center justify-center rounded-md outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50'
              />
            }
          >
            <span aria-hidden='true' className={cn('size-2 shrink-0 rounded-full', tone)} />
          </TooltipTrigger>
          <TooltipContent side='right'>{tooltip}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return (
    <p title={label} className='flex items-center gap-2 text-xs text-muted-foreground'>
      <span aria-hidden='true' className={cn('size-2 shrink-0 rounded-full', tone)} />
      <span className='truncate'>{label}</span>
    </p>
  );
}
