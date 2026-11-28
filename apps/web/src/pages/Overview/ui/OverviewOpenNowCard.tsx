import { useId, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import {
  CARD_TITLE,
  Card,
  CardContent,
  CardHeader,
  Empty,
  EmptyDescription,
  EmptyHeader,
  MissingReading,
  SkeletonRows,
} from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import { CORE_GAP, type OverviewRuntime } from '../lib/Overview.lib';
import { toCoreGapText } from './Overview.trafficText';

export function OverviewOpenNowCard({
  title,
  gap,
  empty,
  children,
}: {
  title: string;
  gap: OverviewRuntime['connectionsGap'] | undefined;
  empty: string;
  children: ReactElement | null;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const headingId = useId();
  let message = empty;
  if (gap === 'offline') message = t('openNow.offline');
  else if (gap != null) message = toCoreGapText(t, gap);

  return (
    <Card role='region' aria-labelledby={headingId} aria-busy={gap === null} className='@container min-w-0 gap-2'>
      <CardHeader>
        <h3 id={headingId} className={CARD_TITLE}>
          {title}
        </h3>
      </CardHeader>
      <CardContent>
        {gap === null ? (
          <SkeletonRows rows={2} className='p-0' />
        ) : (
          (children ?? (
            <Empty className='items-start p-0 text-left'>
              <EmptyHeader>
                <EmptyDescription>
                  {gap === CORE_GAP.Stopped ? <MissingReading reason={message} /> : message}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ))
        )}
      </CardContent>
    </Card>
  );
}
