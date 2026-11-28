import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import { formatBytes } from '@shared/lib/format';
import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewOpenDevice } from '../model/Overview.openConnections';

export function OverviewOpenDevices({
  rows,
  more,
  sourceLabel,
  deviceLink,
}: {
  rows: readonly OverviewOpenDevice[];
  more: number;
  sourceLabel: (ip: string) => string;
  deviceLink: (ip: string) => PageLink | undefined;
}) {
  const { t } = useTranslation(OVERVIEW_NS);

  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics when list markers are hidden. */}
      <ol className='divide-y divide-border' role='list'>
        {rows.map(({ key, connections, volume }) => {
          const label = sourceLabel(key);
          const link = deviceLink(key);

          return (
            <li
              key={key}
              className='grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 py-2 @3xs:grid-cols-[minmax(0,1fr)_auto_auto]'
            >
              <bdi className={cn('col-span-2 wrap-anywhere @3xs:col-span-1', label === key && 'font-mono text-xs')}>
                {link === undefined ? (
                  label
                ) : (
                  <Link
                    {...link}
                    aria-label={t('links.device', { name: label })}
                    className='underline underline-offset-2 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:items-center'
                  >
                    {label}
                  </Link>
                )}
              </bdi>
              <data
                value={connections}
                className='text-xs wrap-anywhere text-muted-foreground tabular-nums @3xs:text-right'
              >
                {t('openNow.connectionCount', { count: connections })}
              </data>
              <data value={volume} className='text-right font-mono text-xs tabular-nums'>
                {formatBytes(volume)}
              </data>
            </li>
          );
        })}
      </ol>
      {more > 0 && <p className='pt-2 text-xs text-muted-foreground'>{t('openNow.moreDevices', { count: more })}</p>}
    </>
  );
}
