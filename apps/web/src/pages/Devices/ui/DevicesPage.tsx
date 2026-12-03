import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useDevices } from '@entities/Device';
import { DeviceRouteSubnets, useDeviceRoute } from '@features/Device/DeviceRoute';
import { SHARED_NS } from '@shared/i18n';
import type { PageLink } from '@shared/lib/navigation';
import { useLiveRegion } from '@shared/lib/useLiveRegion';
import { cn } from '@shared/lib/utils';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  LiveRegion,
  QueryFailure,
  SURFACE,
  SkeletonRows,
} from '@shared/ui';
import { PageHeader } from '@widgets/PageHeader';

import { DEVICES_NS } from '../i18n/Devices.namespace.generated';
import { DevicesRow } from './DevicesRow';
import { DevicesRowDetails } from './DevicesRowDetails';
import { DevicesTableHeader } from './DevicesTableHeader';

/** The header row is also a table row: row numbering starts with it. */
const HEADER_ROWS = 1;

/**
 * LAN devices from DHCP leases and static dnsmasq entries. The order is the
 * daemon's, by address: a router has tens of devices, and sorting with filtering
 * would add nothing here.
 *
 * The remaining lease time is counted from the moment of the last list snapshot, not from
 * the current second: the list is polled once a minute, and a more exact value is not needed.
 *
 * The list is not virtualized for the same reason, but it is built with roles anyway: the header
 * must name the columns, not only mark them up with styles.
 */
export function DevicesPage({
  connectionLink,
  addRuleLink,
  focusedAddress,
  openDetails = false,
}: {
  connectionLink: (source: string) => PageLink;
  addRuleLink?: (device: string) => PageLink;
  focusedAddress?: string | undefined;
  openDetails?: boolean;
}) {
  const { t } = useTranslation(DEVICES_NS);
  const detailsBaseId = useId();
  const devices = useDevices();
  const route = useDeviceRoute();
  const [editing, setEditing] = useState<string | null>(null);
  const [expandedMac, setExpandedMac] = useState<string | null>(null);
  const autoExpandedKey = useRef<string | null>(null);
  const toggleButtons = useRef<Map<string, HTMLButtonElement>>(new Map());
  const { message, announce } = useLiveRegion();
  const list = devices.data ?? [];
  const ipCounts = new Map<string, number>();
  for (const item of list) {
    if (item.ip !== '') {
      ipCounts.set(item.ip, (ipCounts.get(item.ip) ?? 0) + 1);
    }
  }
  const focusedMac = list.find(
    ({ ip, mac }) => (focusedAddress !== undefined && ip !== '' && ip === focusedAddress) || mac === focusedAddress
  )?.mac;
  const expandedIndex = expandedMac === null ? -1 : list.findIndex(({ mac }) => mac === expandedMac);
  const hasExpandedRow = expandedIndex !== -1;

  useEffect(
    function syncExpandedDetailsFromRoute() {
      if (!openDetails || focusedAddress === undefined) {
        autoExpandedKey.current = null;
        return;
      }

      if (focusedMac === undefined) {
        return;
      }

      const key = `${focusedAddress}|${String(openDetails)}`;
      if (autoExpandedKey.current === key) {
        return;
      }

      autoExpandedKey.current = key;
      setExpandedMac(focusedMac);
    },
    [focusedAddress, focusedMac, openDetails]
  );

  const registerToggle = useCallback((mac: string, node: HTMLButtonElement | null) => {
    if (node === null) {
      toggleButtons.current.delete(mac);
      return;
    }
    toggleButtons.current.set(mac, node);
  }, []);

  const onToggleDetails = useCallback((mac: string) => {
    setExpandedMac((current) => (current === mac ? null : mac));
  }, []);

  const onCloseDetails = useCallback((mac: string) => {
    toggleButtons.current.get(mac)?.focus();
    setExpandedMac((current) => (current === mac ? null : current));
  }, []);

  const onDone = useCallback(
    (label: string | null) => {
      setEditing(null);

      if (label !== null) {
        announce(t('announce.renamed', { device: label }));
      }
    },
    [announce, t]
  );

  return (
    <>
      <PageHeader title={t('section.devices', { ns: SHARED_NS })} />

      <LiveRegion message={message} />

      <div className='flex min-h-0 grow flex-col gap-5 overflow-y-auto px-4 py-5 *:shrink-0 sm:px-6'>
        {route.model !== null && (
          <DeviceRouteSubnets model={route.model} etag={route.etag} locked={route.locked} onApply={route.apply} />
        )}

        {route.modelQuery.isLoadingError && <QueryFailure messageKey='source.dataplane' query={route.modelQuery} />}

        {devices.isPending && <SkeletonRows className={SURFACE} />}

        {devices.isLoadingError && <QueryFailure messageKey='source.devices' query={devices} />}

        {devices.isSuccess && list.length === 0 && (
          <Empty className='border'>
            <EmptyHeader>
              <EmptyTitle>{t('empty.title')}</EmptyTitle>
              <EmptyDescription className='max-w-prose text-pretty'>{t('empty.description')}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}

        {list.length > 0 && (
          <section className={cn('flex min-w-0 flex-col overflow-hidden', SURFACE)}>
            <div
              role='table'
              aria-label={t('title')}
              aria-rowcount={list.length + HEADER_ROWS + (hasExpandedRow ? 1 : 0)}
            >
              <DevicesTableHeader />

              <div role='rowgroup'>
                {list.map((device, position) => {
                  const expanded = expandedMac === device.mac;
                  const detailsId = `${detailsBaseId}-${String(position)}`;
                  const extraOffset = hasExpandedRow && position > expandedIndex ? 1 : 0;
                  const rowIndex = position + 1 + HEADER_ROWS + extraOffset;

                  return (
                    <Fragment key={device.mac}>
                      <DevicesRow
                        connectionLink={connectionLink}
                        device={device}
                        rowIndex={rowIndex}
                        editing={editing === device.mac}
                        expanded={expanded}
                        detailsId={detailsId}
                        linked={focusedMac === device.mac}
                        onEdit={setEditing}
                        onDone={onDone}
                        onToggleDetails={onToggleDetails}
                        registerToggle={registerToggle}
                        routeModel={route.model}
                        routeEtag={route.etag}
                        routeLocked={route.locked}
                        onRoute={route.apply}
                        now={devices.dataUpdatedAt}
                      />
                      {expanded && (
                        <div
                          role='row'
                          aria-rowindex={rowIndex + 1}
                          className='relative border-b border-border bg-muted px-4 py-3.5 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-selected-edge last:border-b-0 motion-safe:animate-in motion-safe:fade-in motion-reduce:animate-none md:pl-12'
                        >
                          <div role='cell' aria-colspan={7} className='w-full min-w-0'>
                            <DevicesRowDetails
                              id={detailsId}
                              device={device}
                              canTargetByIp={device.ip !== '' && ipCounts.get(device.ip) === 1}
                              connectionLink={connectionLink}
                              addRuleLink={addRuleLink}
                              onClose={() => {
                                onCloseDetails(device.mac);
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </Fragment>
                  );
                })}
              </div>
            </div>

            <p role='status' className='border-t border-border px-3.5 py-2 text-xs text-muted-foreground'>
              {t('footer.rows', { count: list.length })}
            </p>
          </section>
        )}
      </div>
    </>
  );
}
