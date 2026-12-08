import { Link } from '@tanstack/react-router';
import type { ParseKeys } from 'i18next';
import { ChevronDown, ChevronRight, Pencil } from 'lucide-react';
import { memo, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import type { DataplaneChange, DataplaneModel } from '@entities/Dataplane';
import { isNameSource, type Device, type NameSource } from '@entities/Device';
import { DeviceRenameForm } from '@features/Device/DeviceRename';
import { DeviceRouteSwitch } from '@features/Device/DeviceRoute';
import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';
import { Button, buttonVariants } from '@shared/ui';

import { DEVICES_NS } from '../i18n/Devices.namespace.generated';
import { DEVICES_COLUMN } from './DevicesColumns';
import { DevicesLease } from './DevicesLease';

/**
 * The table must cover the daemon's set: a new source is a compile error
 * here. `none` needs no explanation: there is no name, and the row is labelled by address.
 */
const NAME_SOURCE_KEY: Readonly<Record<NameSource, ParseKeys<typeof DEVICES_NS> | null>> = {
  custom: 'nameSource.custom',
  static: 'nameSource.static',
  dhcp: 'nameSource.dhcp',
  none: null,
};

function focusLinkedDevice(row: HTMLDivElement | null) {
  row?.focus({ preventScroll: true });
  if (typeof row?.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' });
}

/**
 * Device row. The label is the first thing read: it names the device across
 * the whole panel. Renaming opens in the same cell, not in a side panel:
 * one field is edited, and there is no reason to pull the eye away from the row.
 */
function DevicesRowProto({
  connectionLink,
  device,
  rowIndex,
  editing,
  expanded,
  detailsId,
  linked,
  onEdit,
  onDone,
  onToggleDetails,
  registerToggle,
  routeModel,
  routeEtag,
  routeLocked,
  onRoute,
  now,
}: {
  connectionLink: (source: string) => PageLink;
  device: Device;
  rowIndex: number;
  editing: boolean;
  expanded: boolean;
  detailsId: string;
  linked: boolean;
  onEdit: (mac: string) => void;
  /** Editing closed: `label` is the new label or `null` if it was cancelled. */
  onDone: (label: string | null) => void;
  onToggleDetails: (mac: string) => void;
  registerToggle: (mac: string, node: HTMLButtonElement | null) => void;
  /** Dataplane model; `null` means not read, and the toggle is unavailable. */
  routeModel: DataplaneModel | null;
  routeEtag: string | null;
  routeLocked: boolean;
  onRoute: (change: DataplaneChange) => void;
  /** Moment of the list snapshot in milliseconds: the remaining lease time is counted from it. */
  now: number;
}) {
  const { t } = useTranslation(DEVICES_NS);
  const sourceId = useId();
  const details = useRef<HTMLButtonElement>(null);
  const sourceKey = isNameSource(device.nameSource) ? NAME_SOURCE_KEY[device.nameSource] : null;
  const sourceText = sourceKey === null ? undefined : t(sourceKey);
  const isIpLabel = device.label === device.ip;
  let labelClass = 'min-w-0 truncate text-sm';
  if (isIpLabel) {
    labelClass = device.ip.includes(':')
      ? 'min-w-0 font-mono text-sm tabular-nums wrap-anywhere'
      : 'min-w-0 shrink-0 font-mono text-sm whitespace-nowrap tabular-nums';
  }

  return (
    <div
      ref={linked ? focusLinkedDevice : undefined}
      role='row'
      tabIndex={linked ? -1 : undefined}
      aria-current={linked ? 'location' : undefined}
      aria-rowindex={rowIndex}
      onKeyDown={(event) => {
        if (
          !expanded ||
          editing ||
          event.key !== 'Escape' ||
          !(event.target instanceof Node) ||
          !event.currentTarget.contains(event.target)
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        onToggleDetails(device.mac);
      }}
      className={cn(
        DEVICES_COLUMN.Row,
        expanded && 'bg-selected before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-selected-edge',
        linked && 'bg-selected outline-1 -outline-offset-1 outline-selected-edge focus-visible:outline-2'
      )}
    >
      <span role='cell' className={DEVICES_COLUMN.Label}>
        <Button
          ref={(node) => {
            details.current = node;
            registerToggle(device.mac, node);
          }}
          type='button'
          variant='outline'
          size='icon-sm'
          aria-expanded={expanded}
          aria-controls={expanded ? detailsId : undefined}
          aria-label={t('row.detailsOf', { device: device.label })}
          onClick={() => {
            onToggleDetails(device.mac);
          }}
          className='size-6 shrink-0 rounded-md text-muted-foreground pointer-coarse:min-h-11 pointer-coarse:min-w-11'
        >
          {expanded ? (
            <ChevronDown className='size-3.5' aria-hidden='true' />
          ) : (
            <ChevronRight className='size-3.5' aria-hidden='true' />
          )}
        </Button>

        {editing ? (
          <DeviceRenameForm device={device} onDone={onDone} />
        ) : (
          <>
            {/* On a wide screen the name source is in a tooltip; a
                phone has no tooltips, so it goes on a second line. */}
            <span className='flex min-w-0 flex-col'>
              <span title={sourceText} className={labelClass}>
                {device.label}
              </span>
              {sourceText !== undefined && (
                <span id={sourceId} className='truncate text-xs text-muted-foreground md:sr-only'>
                  {sourceText}
                </span>
              )}
            </span>
            <Button
              variant='ghost'
              size='icon-sm'
              aria-label={t('row.rename', { device: device.label })}
              aria-describedby={sourceText === undefined ? undefined : sourceId}
              onClick={() => {
                onEdit(device.mac);
              }}
            >
              <Pencil aria-hidden='true' />
            </Button>
          </>
        )}
      </span>

      <span role='cell' className={DEVICES_COLUMN.Ip}>
        {device.ip === '' ? t('row.noIp') : device.ip}
      </span>

      <span role='cell' className={DEVICES_COLUMN.Mac}>
        {device.mac}
      </span>

      <span role='cell' className={DEVICES_COLUMN.Lease}>
        <span aria-hidden='true' className={DEVICES_COLUMN.CardLabel}>
          {t('column.lease')}
        </span>
        <DevicesLease device={device} now={now} />
      </span>

      <span role='cell' className={DEVICES_COLUMN.Online}>
        <span className={cn('flex items-center gap-1.5', device.online ? 'text-signal-ok' : 'text-muted-foreground')}>
          <span aria-hidden='true' className='size-2 rounded-full bg-current' />
          {device.online ? t('online.yes') : t('online.no')}
        </span>
      </span>

      <span role='cell' className={DEVICES_COLUMN.Route}>
        <span aria-hidden='true' className={DEVICES_COLUMN.CardLabel}>
          {t('column.route')}
        </span>
        <DeviceRouteSwitch
          source={device}
          label={device.label}
          model={routeModel}
          etag={routeEtag}
          locked={routeLocked}
          fallbackFocus={details}
          onRoute={onRoute}
        />
      </span>

      <span role='cell' className={DEVICES_COLUMN.RowActions}>
        {device.ip !== '' && (
          <Link
            {...connectionLink(device.ip)}
            aria-label={t('row.connectionsOf', { device: device.label })}
            // Styled as a button but stays a link: `Button` with `render` puts
            // `role="button"` on top of `<a href>`.
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
          >
            {t('row.connections')}
          </Link>
        )}
      </span>
    </div>
  );
}

export const DevicesRow = memo(DevicesRowProto);
