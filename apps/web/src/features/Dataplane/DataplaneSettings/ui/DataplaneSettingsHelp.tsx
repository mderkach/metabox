import { useTranslation } from 'react-i18next';

import { DATAPLANE_SETTINGS_NS } from '../i18n/DataplaneSettings.namespace.generated';

export function DataplaneSettingsHelp() {
  const { t } = useTranslation(DATAPLANE_SETTINGS_NS);
  return (
    <details className='text-sm'>
      <summary className='cursor-pointer py-2 font-medium focus-visible:outline-ring pointer-coarse:min-h-11'>
        {t('dnsHelpTitle')}
      </summary>
      <p className='pt-2 text-pretty text-muted-foreground'>{t('dnsHelp')}</p>
    </details>
  );
}
