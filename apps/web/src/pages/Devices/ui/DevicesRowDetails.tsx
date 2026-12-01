import { Link } from '@tanstack/react-router';
import { Plus, X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import type { Device } from '@entities/Device';
import { isLiteralRuleIp } from '@entities/Rule';
import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';
import { Button, buttonVariants } from '@shared/ui';

import { DEVICES_NS } from '../i18n/Devices.namespace.generated';
import { useDeviceRowDetails } from '../lib/Devices.useDetails';
import { DevicesConnectionList } from './DevicesConnectionList';
import { DevicesRuleList } from './DevicesRuleList';

export function DevicesRowDetails({
  id,
  device,
  canTargetByIp = true,
  connectionLink,
  addRuleLink,
  onClose,
}: {
  id: string;
  device: Device;
  canTargetByIp?: boolean;
  connectionLink: (source: string) => PageLink;
  addRuleLink?: (device: string) => PageLink;
  onClose: () => void;
}) {
  const headingId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const { t } = useTranslation(DEVICES_NS);
  const { rules, connections, outboundTypes } = useDeviceRowDetails({ ip: device.ip, mac: device.mac });
  const canAddRule = addRuleLink !== undefined && canTargetByIp && isLiteralRuleIp(device.ip);

  useEffect(
    function closeDetailsOnEscape() {
      function onDocumentKeyDown(event: KeyboardEvent) {
        if (event.key !== 'Escape') {
          return;
        }
        const active = document.activeElement;
        if (active === null || containerRef.current?.contains(active) !== true) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }

      document.addEventListener('keydown', onDocumentKeyDown);
      return function removeEscapeListener() {
        document.removeEventListener('keydown', onDocumentKeyDown);
      };
    },
    [onClose]
  );

  return (
    <div id={id} ref={containerRef} role='region' aria-labelledby={headingId} className='flex flex-col gap-4'>
      <h3 id={headingId} className='sr-only'>
        {t('details.regionLabel', { device: device.label })}
      </h3>

      <div className='flex flex-col gap-2.5'>
        <div className='flex items-start justify-between gap-2'>
          <div className='min-w-0 grow'>
            <DevicesRuleList detail={rules} outboundTypes={outboundTypes} />
          </div>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            aria-label={t('details.closeOf', { device: device.label })}
            onClick={onClose}
            className='shrink-0 text-muted-foreground hover:text-foreground'
          >
            <X className='size-4' aria-hidden='true' />
          </Button>
        </div>

        {canAddRule && (
          <div>
            <Link {...addRuleLink(device.mac)} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
              <Plus className='mr-1.5 size-3.5' aria-hidden='true' />
              {t('details.addRule')}
            </Link>
          </div>
        )}
      </div>

      <DevicesConnectionList
        deviceIp={device.ip}
        deviceLabel={device.label}
        detail={connections}
        connectionLink={connectionLink}
      />
    </div>
  );
}
