import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { FacetFilter, type FacetText, type FacetValue } from '@shared/ui';

import { EDITOR_NS } from '../i18n/Editor.namespace.generated';
import type { RuleFilterState } from '../lib/Editor.filter';

/** LAN-device facet: shows device labels with address details beside them. */
export function EditorDeviceFacets({ filter }: { filter: RuleFilterState }) {
  const { t } = useTranslation(EDITOR_NS);
  const { devices, device, devicesState, setDevice } = filter;

  const values = useMemo<FacetValue[]>(
    () => devices.map((group) => ({ value: group.id, count: group.count })),
    [devices]
  );
  const byId = useMemo(() => new Map(devices.map((group) => [group.id, group])), [devices]);

  const describe = useCallback(
    (value: string): FacetText => {
      const entry = byId.get(value);

      if (entry === undefined) {
        return { label: value, detail: null };
      }

      const detailTarget = entry.ip !== '' ? entry.ip : entry.mac;

      return {
        label: entry.label,
        detail: detailTarget !== '' && entry.label !== detailTarget ? detailTarget : null,
      };
    },
    [byId]
  );

  let emptyMessage = t('devices.empty');

  if (devicesState === 'loading') {
    emptyMessage = t('source.loading', { ns: SHARED_NS });
  } else if (devicesState === 'unavailable') {
    emptyMessage = t('devices.unavailable');
  }

  return (
    <FacetFilter
      label={t('devices.label')}
      values={values}
      selected={device}
      describe={describe}
      emptyMessage={emptyMessage}
      onSelectedChange={setDevice}
    />
  );
}
