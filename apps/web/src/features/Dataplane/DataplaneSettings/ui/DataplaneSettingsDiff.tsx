import { useTranslation } from 'react-i18next';

import { ACL_MODE, type DataplaneModel } from '@entities/Dataplane';

import { DATAPLANE_SETTINGS_NS } from '../i18n/DataplaneSettings.namespace.generated';
import { sameNetworks } from '../model/DataplaneSettings.model';
import { DataplaneSettingsRow } from './DataplaneSettingsRow';

export function DataplaneSettingsDiff({ current, proposed }: { current: DataplaneModel; proposed: DataplaneModel }) {
  const { t } = useTranslation(DATAPLANE_SETTINGS_NS);
  const networkChanged = !sameNetworks(current.lanInterface, proposed.lanInterface);
  let scope = proposed.aclMode;
  if (scope === ACL_MODE.All) scope = t('scopeAll');
  if (scope === ACL_MODE.Listed) scope = t('scopeListed');
  return (
    <div className='space-y-3 text-sm'>
      <dl>
        {current.enabled !== proposed.enabled && (
          <DataplaneSettingsRow label={t('enabled')}>
            <del>{t(current.enabled ? 'on' : 'off')}</del> → <strong>{t(proposed.enabled ? 'on' : 'off')}</strong>
          </DataplaneSettingsRow>
        )}
        {current.dnsHijack !== proposed.dnsHijack && (
          <DataplaneSettingsRow label={t('dns')}>
            <del>{t(current.dnsHijack ? 'on' : 'off')}</del> → <strong>{t(proposed.dnsHijack ? 'on' : 'off')}</strong>
          </DataplaneSettingsRow>
        )}
        {networkChanged && (
          <DataplaneSettingsRow label={t('networks')}>
            <span className='block'>
              {t('current')}: {current.lanInterface.join(', ') || t('noNetworks')}
            </span>
            <strong className='block'>
              {t('proposed')}: {proposed.lanInterface.join(', ') || t('noNetworks')}
            </strong>
          </DataplaneSettingsRow>
        )}
        <DataplaneSettingsRow label={t('scope')}>{scope}</DataplaneSettingsRow>
      </dl>
      <p className='text-pretty text-muted-foreground'>{t('scopeUnchanged')}</p>
      {networkChanged && (
        <p role='note' className='rounded-md border border-signal-warn/40 bg-signal-warn/10 p-3 text-pretty'>
          {t('networkWarning')}
        </p>
      )}
    </div>
  );
}
