import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { LATENCY_LEVEL, toServerDelayLabel } from '@entities/Proxy';
import { ROUTE_NS } from '@entities/Route';
import { Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OutboundLatency } from '../model/Overview.outbounds';

export function OverviewOutboundFailure({ failures, latency }: { failures: string; latency: OutboundLatency | null }) {
  const { t } = useTranslation(OVERVIEW_NS);
  const trigger = useRef<HTMLButtonElement>(null);
  const usual = latency?.reading.usual;
  const measured =
    latency !== null && latency.reading.meter.delay !== null && latency.reading.level !== LATENCY_LEVEL.NoAnswer;

  return (
    <>
      {measured ? (
        <Popover>
          <PopoverTrigger
            openOnHover
            ref={trigger}
            render={
              <Button
                type='button'
                size='xs'
                variant='ghost'
                className='h-auto w-full min-w-0 justify-start px-0 py-0 text-start text-xs leading-4 font-semibold whitespace-normal text-signal-bad pointer-coarse:min-h-11'
              />
            }
          >
            {failures}
          </PopoverTrigger>
          <PopoverContent
            align='start'
            finalFocus={(interaction) => (interaction === 'keyboard' ? trigger.current : false)}
            className='max-h-(--available-height) max-w-[calc(100vw-2rem)] overflow-y-auto wrap-anywhere in-data-anchor-hidden:invisible motion-reduce:animate-none!'
          >
            <PopoverTitle>
              {t('outbounds.activeLatency', { name: latency.server.label ?? latency.server.tag })}
            </PopoverTitle>
            <p className='font-mono tabular-nums'>{toServerDelayLabel(t, latency.latency)}</p>
            {usual != null && (
              <p className='text-xs text-muted-foreground'>
                {t('outbounds.usually', { value: usual })}
                {latency.automatedNorm && <> · {t('origin.computed', { ns: ROUTE_NS })}</>}
              </p>
            )}
          </PopoverContent>
        </Popover>
      ) : (
        <p className='text-xs leading-4 font-semibold text-signal-bad'>{failures}</p>
      )}
      <p className='text-xs leading-4 text-muted-foreground'>{t('outbounds.othersAvailable')}</p>
    </>
  );
}
