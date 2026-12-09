import { useId, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import {
  ACL_MODE,
  ROUTE_REASON,
  isRouted,
  routeReason,
  withDeviceRoute,
  type DataplaneChange,
  type DataplaneModel,
  type RouteSource,
} from '@entities/Dataplane';
import { Switch } from '@shared/ui';

import { useDeviceRoutePreview } from '../api/DeviceRoutePreview.api';
import { DEVICE_ROUTE_NS } from '../i18n/DeviceRoute.namespace.generated';
import { DeviceRouteConfirm } from './DeviceRouteConfirm';
import { DeviceRouteReason } from './DeviceRouteReason';

/**
 * The "through sing-box" toggle in the device row. The position comes from the
 * model on the device and does not change until it is reread: switching only
 * opens a confirmation, and the change is driven by the apply cycle.
 */
export function DeviceRouteSwitch({
  source,
  label,
  model,
  etag,
  locked,
  fallbackFocus,
  onRoute,
}: {
  source: RouteSource;
  /** Device label in the confirmation text and the accessible name. */
  label: string;
  /** `null` renders nothing: the screen shows the model read state itself. */
  model: DataplaneModel | null;
  etag: string | null;
  locked: boolean;
  fallbackFocus: RefObject<HTMLElement | null>;
  onRoute: (change: DataplaneChange) => void;
}) {
  const { t } = useTranslation(DEVICE_ROUTE_NS);
  const [selection, setSelection] = useState<{ source: RouteSource; routed: boolean; label: string } | null>(null);
  const noteId = useId();
  const trigger = useRef<HTMLElement>(null);
  const selected = selection?.source;
  const sourceChanged =
    selected !== undefined &&
    (selected.ip !== source.ip || selected.mac !== source.mac || selected.static !== source.static);
  const review = useDeviceRoutePreview(etag, sourceChanged);
  if (model === null) return null;

  const reason = routeReason(model, source);

  const all = model.aclMode === ACL_MODE.All;
  const describedBy = reason === null ? undefined : noteId;

  return (
    <>
      <span className='flex items-center gap-2'>
        <Switch
          ref={trigger}
          checked={all || isRouted(reason)}
          disabled={locked || model.aclMode !== ACL_MODE.Listed || reason?.kind === ROUTE_REASON.ExcludedSubnet}
          aria-label={t('switch.label', { device: label })}
          aria-describedby={all ? undefined : describedBy}
          onCheckedChange={(routed) => {
            setSelection({ source, routed, label });
            review.start({ model: withDeviceRoute(model, source, routed), base: etag });
          }}
        />
        {all ? (
          <span className='text-xs text-muted-foreground'>{t('switch.forAll')}</span>
        ) : (
          reason !== null && <DeviceRouteReason id={noteId} reason={reason} />
        )}
      </span>

      <DeviceRouteConfirm
        title={t(selection?.routed === true ? 'dialog.on' : 'dialog.off', { device: selection?.label ?? label })}
        review={review}
        locked={locked}
        trigger={trigger}
        fallbackFocus={fallbackFocus}
        onApply={onRoute}
      />
    </>
  );
}
