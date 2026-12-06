import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { Badge } from '@shared/ui';

export function ConfigNodeFormDeprecatedBadge({ id }: { id?: string }) {
  const { t } = useTranslation(SHARED_NS);

  return (
    <Badge id={id} variant='outline' className='border-signal-warn/40 text-signal-warn'>
      {t('configField.deprecated')}
    </Badge>
  );
}
