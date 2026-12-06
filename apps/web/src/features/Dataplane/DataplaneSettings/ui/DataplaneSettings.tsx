import { Link } from '@tanstack/react-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isApplyActive, useDaemonStatus, useRuntimeStream } from '@entities/Daemon';
import {
  isDataplaneUnavailable,
  useDataplane,
  useDataplaneNetworks,
  useDataplaneTransaction,
} from '@entities/Dataplane';
import type { PageLink, StaticPagePath } from '@shared/lib/navigation';
import { Button, CARD_TITLE, Card, CardContent, CardHeader, QueryFailure, SkeletonRows } from '@shared/ui';

import { DATAPLANE_SETTINGS_NS } from '../i18n/DataplaneSettings.namespace.generated';
import { SETTINGS_ACTION } from './DataplaneSettings.styles';
import { DataplaneSettingsEditor } from './DataplaneSettingsEditor';
import { DataplaneSettingsHelp } from './DataplaneSettingsHelp';
import { DataplaneSettingsValues } from './DataplaneSettingsValues';

export function DataplaneSettings({
  devicesTo,
  simpleTo,
  inboundsTo,
  routeTo,
  onApplied,
}: {
  devicesTo: StaticPagePath;
  simpleTo: StaticPagePath;
  inboundsTo: PageLink;
  routeTo: PageLink;
  onApplied: () => void;
}) {
  const { t } = useTranslation(DATAPLANE_SETTINGS_NS);
  useRuntimeStream();
  const data = useDataplane({ refreshObservation: true });
  const networks = useDataplaneNetworks();
  const status = useDaemonStatus();
  const transaction = useDataplaneTransaction(status.data?.dataplaneTransaction?.id ?? null);
  const active =
    isApplyActive(transaction.data?.phase ?? status.data?.dataplaneTransaction?.phase) ||
    isApplyActive(status.data?.transaction?.phase);
  const [editing, setEditing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const refetchData = data.refetch;
  const refetchStatus = status.refetch;
  const refresh = useCallback(
    function refreshSavedSettings() {
      void refetchData();
      void refetchStatus();
    },
    [refetchData, refetchStatus]
  );
  const locked =
    active ||
    status.data === undefined ||
    status.isError ||
    data.isError ||
    Boolean(data.data?.appliedReason) ||
    data.data?.etag === null;
  return (
    <Card role='region' aria-label={t('title')} className='min-w-0 wrap-anywhere'>
      <CardHeader>
        <h3 ref={heading} tabIndex={-1} className={CARD_TITLE}>
          {t('title')}
        </h3>
        <p className='text-sm text-pretty text-muted-foreground'>{t('description')}</p>
      </CardHeader>
      <CardContent className='space-y-4'>
        {data.isPending && <SkeletonRows />}
        {data.data === undefined &&
          data.isError &&
          (isDataplaneUnavailable(data.error) ? (
            <p role='status' className='text-sm text-pretty'>
              {t('unavailable')}
            </p>
          ) : (
            <QueryFailure messageKey='source.dataplane' query={data} />
          ))}
        {data.data !== undefined && (
          <>
            {active && (
              <p role='status' className='text-sm text-pretty'>
                {t('busy')}
              </p>
            )}
            {Boolean(data.data.appliedReason) && (
              <p role='status' className='text-sm text-pretty'>
                {t('observationUnavailable')}
              </p>
            )}
            {status.isError && (
              <p role='status' className='text-sm'>
                {t('statusUnknown')}
              </p>
            )}
            {data.isError && <QueryFailure messageKey='source.dataplane' query={data} />}
            {!editing && (
              <Button
                className={SETTINGS_ACTION}
                variant='outline'
                disabled={locked}
                onClick={() => {
                  setEditing(true);
                }}
              >
                {t('edit')}
              </Button>
            )}
            {editing ? (
              <DataplaneSettingsEditor
                data={data.data}
                locked={locked}
                refresh={refresh}
                onCancel={() => {
                  setEditing(false);
                  heading.current?.focus();
                }}
                onApplied={() => {
                  setEditing(false);
                  heading.current?.focus();
                  onApplied();
                }}
                devicesTo={devicesTo}
                inboundsTo={inboundsTo}
                routeTo={routeTo}
              />
            ) : (
              <DataplaneSettingsValues data={data.data} networks={networks.data ?? []} />
            )}
            <DataplaneSettingsHelp />
            <div className='flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium'>
              <Link
                to={simpleTo}
                className='inline-flex items-center py-2 underline underline-offset-3 hover:text-primary focus-visible:outline-ring pointer-coarse:min-h-11'
              >
                {t('scopeLink')}
              </Link>
              <Link
                to={devicesTo}
                className='inline-flex items-center py-2 underline underline-offset-3 hover:text-primary focus-visible:outline-ring pointer-coarse:min-h-11'
              >
                {t('devicesLink')}
              </Link>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
