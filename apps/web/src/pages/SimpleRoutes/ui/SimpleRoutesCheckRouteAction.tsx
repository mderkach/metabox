import { Link } from '@tanstack/react-router';
import { Stethoscope } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import {
  Button,
  buttonVariants,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@shared/ui';

import { SIMPLE_ROUTES_NS } from '../i18n/SimpleRoutes.namespace.generated';
import type { SimpleRoutesLinks } from '../model/SimpleRoutes.links';
import type { SimpleRuleCheckTarget } from '../model/SimpleRoutes.model';

export function SimpleRoutesCheckRouteAction({
  serviceLabel,
  target,
  diagnosticsLink,
}: {
  serviceLabel: string;
  target: SimpleRuleCheckTarget;
  diagnosticsLink: SimpleRoutesLinks['diagnostics'];
}) {
  const { t } = useTranslation(SIMPLE_ROUTES_NS);

  if (target.kind === 'draft') {
    return (
      <Popover>
        <PopoverTrigger
          render={
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={t('checkRoute.draftForService', { service: serviceLabel })}
              className='text-muted-foreground opacity-60 hover:opacity-100 max-md:h-auto max-md:min-h-11 max-md:w-auto max-md:gap-1.5 max-md:px-2 max-md:text-xs pointer-coarse:min-h-11'
            />
          }
        >
          <Stethoscope aria-hidden='true' />
          <span className='whitespace-nowrap md:sr-only'>{t('checkRoute.draftShort')}</span>
        </PopoverTrigger>
        <PopoverContent className='w-auto max-w-xs text-xs'>{t('checkRoute.draftHint')}</PopoverContent>
      </Popover>
    );
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Link
              {...diagnosticsLink({
                rule: target.appliedIndex + 1,
                service: target.service,
                ...(target.etag !== undefined ? { etag: target.etag } : {}),
              })}
              aria-label={t('checkRoute.forService', { service: serviceLabel })}
              className={cn(
                buttonVariants({ variant: 'ghost', size: 'icon-sm' }),
                'max-md:h-auto max-md:min-h-11 max-md:w-auto max-md:gap-1.5 max-md:px-2 max-md:text-xs pointer-coarse:min-h-11'
              )}
            />
          }
        >
          <Stethoscope aria-hidden='true' />
          <span className='whitespace-nowrap md:sr-only'>{t('checkRoute.action')}</span>
        </TooltipTrigger>
        <TooltipContent>{t('checkRoute.action')}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
