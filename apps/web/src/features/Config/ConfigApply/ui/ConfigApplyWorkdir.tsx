import { CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { WorkdirMismatch } from '@entities/Config';
import { Alert, AlertDescription, AlertTitle } from '@shared/ui';

import { CONFIG_APPLY_NS } from '../i18n/ConfigApply.namespace.generated';
import { toWorkdirCommand } from '../model/ConfigApply.workdir';

/** The command is built from the directory named by the daemon: the panel does not invent the config path. */
export function ConfigApplyWorkdir({ mismatch }: { mismatch: WorkdirMismatch }) {
  const { t } = useTranslation(CONFIG_APPLY_NS);

  return (
    <Alert variant='destructive'>
      <CircleAlert />
      <AlertTitle>{t('workdir.title')}</AlertTitle>
      <AlertDescription>
        <p>{t('workdir.description', { workdir: mismatch.workdir, configDir: mismatch.configDir })}</p>
        <pre className='font-mono text-xs whitespace-pre-wrap'>{toWorkdirCommand(mismatch.configDir)}</pre>
        <p className='text-xs'>{t('workdir.sideEffect')}</p>
      </AlertDescription>
    </Alert>
  );
}
