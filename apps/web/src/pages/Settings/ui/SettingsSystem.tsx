import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { SCHEMA_VERSION, useConfigPath, useDaemonStatus } from '@entities/Daemon';
import { CARD_TITLE, Card, CardContent, CardHeader } from '@shared/ui';
import { DaemonServiceControl } from '@widgets/Daemon/DaemonService';

import { SETTINGS_NS } from '../i18n/Settings.namespace.generated';
import { SettingsSystemRow } from './SettingsSystemRow';

export function SettingsSystem({ interception }: { interception: ReactNode }) {
  const { t } = useTranslation(SETTINGS_NS);
  const status = useDaemonStatus();
  const configPath = useConfigPath();

  return (
    <div className='grid min-w-0 items-start gap-4 @min-[100rem]/settings:grid-cols-2 @min-[100rem]/settings:grid-rows-[min-content_1fr] @min-[100rem]/settings:gap-x-6'>
      <Card className='@min-[100rem]/settings:col-start-1 @min-[100rem]/settings:row-start-1'>
        <CardContent>
          <DaemonServiceControl compact />
        </CardContent>
      </Card>

      <div className='min-w-0 @min-[100rem]/settings:col-start-2 @min-[100rem]/settings:row-span-2 @min-[100rem]/settings:row-start-1'>
        {interception}
      </div>

      <Card className='@min-[100rem]/settings:col-start-1 @min-[100rem]/settings:row-start-2'>
        <CardHeader>
          <h3 className={CARD_TITLE}>{t('system.versions')}</h3>
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          <dl className='text-sm'>
            <SettingsSystemRow
              label={t('system.panel')}
              value={status.isPending ? null : (status.data?.version ?? '—')}
            />
            <SettingsSystemRow
              label={t('system.core')}
              value={status.isPending ? null : (status.data?.singboxVersion ?? '—')}
            />
            <SettingsSystemRow label={t('system.schema')} value={SCHEMA_VERSION} />
            <SettingsSystemRow label={t('system.config')} value={configPath} />
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
