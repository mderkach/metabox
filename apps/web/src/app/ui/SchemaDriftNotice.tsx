import { Info, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { SCHEMA_DRIFT, SCHEMA_VERSION, schemaDrift, useServiceState } from '@entities/Daemon';
import { Alert, AlertDescription } from '@shared/ui';

import { APP_NS } from '../i18n';

/**
 * Configuration-section notice when the device's sing-box version differs from the form schema:
 * informational when newer (hidden new fields), warning when older (binary may reject newer fields).
 */
export function SchemaDriftNotice() {
  const { t } = useTranslation(APP_NS);
  const service = useServiceState();
  const binary = service.data?.binary;
  const drift = schemaDrift(binary);

  if (drift === SCHEMA_DRIFT.None) {
    return null;
  }

  return (
    <Alert>
      {drift === SCHEMA_DRIFT.Newer ? <Info /> : <TriangleAlert />}
      <AlertDescription>{t(`drift.${drift}`, { schema: SCHEMA_VERSION, binary })}</AlertDescription>
    </Alert>
  );
}
