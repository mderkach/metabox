import { useTranslation } from 'react-i18next';

import { ACL_MODE, type Dataplane, type DataplaneNetwork } from '@entities/Dataplane';
import { cn } from '@shared/lib/utils';

import { DATAPLANE_SETTINGS_NS } from '../i18n/DataplaneSettings.namespace.generated';
import { DataplaneSettingsRow } from './DataplaneSettingsRow';

export function DataplaneSettingsValues({
  data,
  networks,
}: {
  data: Dataplane;
  networks: readonly DataplaneNetwork[];
}) {
  const { t } = useTranslation(DATAPLANE_SETTINGS_NS);
  const { model } = data;
  const observationUnknown = Boolean(data.appliedReason);
  let scope = model.aclMode;
  if (model.aclMode === ACL_MODE.Listed) scope = t('scopeListed');
  if (model.aclMode === ACL_MODE.All) scope = t('scopeAll');
  let observation = t('rulesAbsent');
  if (data.applied) observation = t('rulesInstalled');
  if (observationUnknown) observation = t('rulesUnknown');
  return (
    <dl className='text-sm'>
      <DataplaneSettingsRow label={t('enabled')}>{t(model.enabled ? 'on' : 'off')}</DataplaneSettingsRow>
      <DataplaneSettingsRow label={t('rules')}>
        <span className={cn(data.applied && !observationUnknown && 'text-signal-ok')}>{observation}</span>
      </DataplaneSettingsRow>
      <DataplaneSettingsRow label={t('networks')}>
        {model.lanInterface.length === 0 ? (
          t('noNetworks')
        ) : (
          <ul className='space-y-1'>
            {model.lanInterface.map((device) => {
              const network = networks.find((entry) => entry.device === device && entry.role === 'local');
              return <li key={device}>{network === undefined ? device : `${network.name} · ${device}`}</li>;
            })}
          </ul>
        )}
      </DataplaneSettingsRow>
      <DataplaneSettingsRow label={t('dns')}>{t(model.dnsHijack ? 'on' : 'off')}</DataplaneSettingsRow>
      <DataplaneSettingsRow label={t('scope')}>{scope}</DataplaneSettingsRow>
    </dl>
  );
}
