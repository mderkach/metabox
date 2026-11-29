import { Link } from '@tanstack/react-router';
import { Trans, useTranslation } from 'react-i18next';

import { formatBytes } from '@shared/lib/format';
import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewOpenDestination } from '../model/Overview.openConnections';

export function OverviewOpenDestinations({
  rows,
  sourceLabel,
  deviceLink,
}: {
  rows: readonly OverviewOpenDestination[];
  sourceLabel: (ip: string) => string;
  deviceLink: (ip: string) => PageLink | undefined;
}) {
  const { t } = useTranslation(OVERVIEW_NS);

  return (
    // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics when list markers are hidden.
    <ol className='divide-y divide-border' role='list'>
      {rows.map(({ key, sources, volume }) => {
        const source = sources.size === 1 ? sources.values().next().value : undefined;
        const label = source === undefined ? undefined : sourceLabel(source);
        const link = source === undefined ? undefined : deviceLink(source);

        return (
          <li
            key={key}
            className='grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 py-2 @lg:grid-cols-[minmax(0,2fr)_auto_minmax(0,1fr)]'
          >
            <bdi className='font-mono text-xs wrap-anywhere'>{key}</bdi>
            <data value={volume} className='text-right font-mono text-xs tabular-nums'>
              {formatBytes(volume)}
            </data>
            <span className='col-span-2 text-xs wrap-anywhere text-muted-foreground @lg:col-span-1'>
              {label === undefined ? (
                t('openNow.deviceCount', { count: sources.size })
              ) : (
                <Trans
                  t={t}
                  i18nKey='openNow.deviceName'
                  values={{ name: label }}
                  components={{
                    device:
                      link === undefined ? (
                        <bdi className={cn(label === source && 'font-mono')} />
                      ) : (
                        <Link
                          {...link}
                          aria-label={t('links.device', { name: label })}
                          className={cn(
                            'underline underline-offset-2 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:items-center',
                            label === source && 'font-mono'
                          )}
                        />
                      ),
                  }}
                />
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
