import { Info } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { Button, Popover, PopoverContent, PopoverDescription, PopoverTrigger } from '@shared/ui';

import { PROXY_GROUPS_NS } from '../i18n/ProxyGroups.namespace.generated';

import layout from './ProxyNodeLayout.module.css';

export function ProxyNormHeading() {
  const { t } = useTranslation(PROXY_GROUPS_NS);
  const trigger = useRef<HTMLButtonElement>(null);
  const dismissedByScroll = useRef(false);
  const [open, setOpen] = useState(false);

  useEffect(
    function dismissWhenAnchorIsHidden() {
      if (!open || trigger.current === null) return;

      const observer = new IntersectionObserver(function closeWhenOutside(entries) {
        if (entries.some((entry) => !entry.isIntersecting)) {
          dismissedByScroll.current = true;
          setOpen(false);
        }
      });
      observer.observe(trigger.current);
      return function disconnectObserver() {
        observer.disconnect();
      };
    },
    [open]
  );

  function changeOpen(next: boolean) {
    if (next) dismissedByScroll.current = false;
    setOpen(next);
  }

  return (
    <div
      className={cn(
        layout.heading,
        'border-b py-2 text-xs font-medium text-muted-foreground @min-[44rem]:tracking-[0.06em] @min-[44rem]:uppercase'
      )}
    >
      <span className={cn(layout.identity, 'hidden ps-7 @min-[44rem]:block')}>{t('metadata.serverColumn')}</span>
      <span className={cn(layout.delay, 'hidden @min-[44rem]:block')}>{t('metadata.currentColumn')}</span>
      <span className={cn(layout.reading, 'hidden @min-[60rem]:block')}>{t('metadata.relativeToNorm')}</span>
      <span className={cn(layout.norm, 'flex items-center gap-1 whitespace-nowrap')}>
        <span>
          {t('metadata.norm')}
          <span aria-hidden='true'> · </span>
          <span>{t('metadata.autoDefault')}</span>
        </span>
        <Popover open={open} onOpenChange={changeOpen}>
          <PopoverTrigger
            ref={trigger}
            aria-label={t('metadata.normHelpLabel')}
            render={
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                className='shrink-0 rounded-md text-muted-foreground hover:text-foreground pointer-coarse:min-h-11 pointer-coarse:min-w-11'
              />
            }
          >
            <Info className='size-3.5' aria-hidden='true' />
          </PopoverTrigger>
          <PopoverContent
            align='start'
            aria-label={t('metadata.normHelpLabel')}
            finalFocus={() => !dismissedByScroll.current}
            className='max-h-(--available-height) max-w-[min(34ch,calc(100vw-2rem))] overflow-y-auto text-pretty normal-case in-data-anchor-hidden:invisible motion-reduce:animate-none!'
          >
            <PopoverDescription className='text-popover-foreground'>{t('metadata.normHelp')}</PopoverDescription>
          </PopoverContent>
        </Popover>
      </span>
      <span className={cn(layout.status, 'hidden @min-[44rem]:block')}>{t('metadata.stateColumn')}</span>
    </div>
  );
}
