import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { CACHE_FILE_PATH, ConfigDocumentState } from '@entities/Config';
import { Alert, AlertAction, AlertDescription, AlertTitle, Button } from '@shared/ui';

import { CONFIG_CACHE_FILE_NS } from '../i18n/ConfigCacheFile.namespace.generated';

/**
 * Warns when remote rule sets exist with `cache_file` disabled (causing startup to fail if a provider is down).
 * Stages the fix into the user's draft on click rather than mutating the config silently.
 */
export function ConfigCacheNotice() {
  const { t } = useTranslation(CONFIG_CACHE_FILE_NS);
  const edit = ConfigDocumentState.use.edit();

  return (
    <Alert variant='destructive' className='max-sm:pr-2.5'>
      <TriangleAlert />
      <AlertTitle>{t('title')}</AlertTitle>
      <AlertDescription>{t('description')}</AlertDescription>
      {/* The primitive places the action absolutely in the top right
          corner; on a narrow screen it overlaps the title, so there it goes
          into the flow. */}
      <AlertAction className='static col-start-2 mt-2 justify-self-start sm:absolute sm:mt-0'>
        <Button
          size='sm'
          onClick={() => {
            edit(CACHE_FILE_PATH, true);
          }}
        >
          {t('enable')}
        </Button>
      </AlertAction>
    </Alert>
  );
}
