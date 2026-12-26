import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { AccessStatusSection } from '@features/Access/AccessStatus';
import { AuthPasswordSection } from '@features/Auth/AuthPassword';
import { AuthSessionsSection } from '@features/Auth/AuthSessions';
import { DataplaneSettings } from '@features/Dataplane/DataplaneSettings';
import { DEVICE_ROUTE_BAR_ID, DEVICE_ROUTE_BAR_READY_EVENT } from '@features/Device/DeviceRoute';
import { McpAccessSection } from '@features/Mcp/McpAccess';
import { SHARED_NS } from '@shared/i18n';
import type { PageLink, StaticPagePath } from '@shared/lib/navigation';
import { PageHeader } from '@widgets/PageHeader';

import { SETTINGS_NS } from '../i18n/Settings.namespace.generated';
import { SettingsSection } from './SettingsSection';
import { SettingsSystem } from './SettingsSystem';

export function SettingsPage({
  devicesTo,
  simpleTo,
  inboundsTo,
  routeTo,
}: {
  devicesTo: StaticPagePath;
  simpleTo: StaticPagePath;
  inboundsTo: PageLink;
  routeTo: PageLink;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  const pendingFocus = useRef(false);
  const focusProgress = useCallback(function focusSettingsProgress() {
    if (!pendingFocus.current) return;
    const bar = document.getElementById(DEVICE_ROUTE_BAR_ID);
    if (bar === null) return;
    bar.focus();
    pendingFocus.current = false;
  }, []);
  useEffect(
    function watchSettingsProgress() {
      document.addEventListener(DEVICE_ROUTE_BAR_READY_EVENT, focusProgress);
      return function stopWatchingSettingsProgress() {
        document.removeEventListener(DEVICE_ROUTE_BAR_READY_EVENT, focusProgress);
      };
    },
    [focusProgress]
  );

  return (
    <div className='@container/settings flex min-h-0 grow flex-col'>
      <PageHeader
        title={t('section.settings', { ns: SHARED_NS })}
        className='px-[max(1rem,calc((100%-36rem)/2))] sm:px-[max(1.5rem,calc((100%-36rem)/2))] @min-[74rem]/settings:px-[max(1.5rem,calc((100%-73.5rem)/2))] @min-[100rem]/settings:px-[max(1.5rem,calc((100%-111rem)/2))]'
      />
      <div className='min-h-0 grow overflow-y-auto px-4 py-5 sm:px-6'>
        <div className='mx-auto grid w-full max-w-xl items-start gap-6 @min-[74rem]/settings:max-w-[73.5rem] @min-[74rem]/settings:grid-cols-2 @min-[100rem]/settings:max-w-[111rem] @min-[100rem]/settings:grid-cols-3'>
          <div className='grid min-w-0 gap-6'>
            <SettingsSection title={t('access.title')}>
              <AuthPasswordSection />
              <AuthSessionsSection />
              <AccessStatusSection />
            </SettingsSection>
            <SettingsSection title={t('agents.title')}>
              <McpAccessSection />
            </SettingsSection>
          </div>
          <SettingsSection title={t('system.title')} className='@min-[100rem]/settings:col-span-2'>
            <SettingsSystem
              configTo={simpleTo}
              interception={
                <DataplaneSettings
                  devicesTo={devicesTo}
                  simpleTo={simpleTo}
                  inboundsTo={inboundsTo}
                  routeTo={routeTo}
                  onApplied={() => {
                    pendingFocus.current = true;
                    focusProgress();
                  }}
                />
              }
            />
          </SettingsSection>
        </div>
      </div>
    </div>
  );
}
