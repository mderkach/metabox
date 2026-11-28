import { useTranslation } from 'react-i18next';

import { useDaemonReachable, useDaemonStatus, useServiceState } from '@entities/Daemon';
import { AuthLogout } from '@features/Auth/AuthLogout';
import { LanguageSwitch } from '@features/Language/LanguageSwitch';
import { ThemeSwitch } from '@features/Theme/ThemeSwitch';
import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';

import { APP_SIDEBAR_NS } from '../i18n/AppSidebar.namespace.generated';
import { useShellServiceStatus } from '../lib/AppSidebar.lib';
import { AppSidebarDrift } from './AppSidebarDrift';
import { AppSidebarServiceDot } from './AppSidebarServiceDot';

/**
 * Service state, theme, language and logout: the sidebar footer on a wide screen and
 * the "More" sheet of the bottom bar on a phone. Returns a fragment — the layout is set by the
 * container.
 */
export function AppSidebarControls({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation(APP_SIDEBAR_NS);
  const reachable = useDaemonReachable();
  const status = useDaemonStatus();
  const serviceState = useServiceState();
  const service = useShellServiceStatus();
  const binaryVersion = serviceState.data?.binary ?? '';
  const statusVersion = status.data?.singboxVersion ?? '';
  let coreVersion: string | null = null;
  if (reachable) {
    if (binaryVersion !== '') coreVersion = binaryVersion;
    else if (statusVersion !== '') coreVersion = statusVersion;
  }

  return (
    <>
      <AppSidebarServiceDot status={service} version={coreVersion} collapsed={collapsed} />

      <AppSidebarDrift collapsed={collapsed} />

      {!collapsed && (
        <dl className='flex flex-col gap-1 text-xs'>
          <div className='flex items-baseline justify-between gap-2'>
            <dt className='shrink-0 text-muted-foreground'>{t('daemon.name', { ns: SHARED_NS })}</dt>
            <dd
              className={cn(
                'min-w-0 text-right wrap-break-word text-muted-foreground',
                status.isSuccess && 'font-mono'
              )}
            >
              {status.isSuccess ? status.data.version : t('daemon.silent')}
            </dd>
          </div>
          {coreVersion !== null && (
            <div className='flex items-baseline justify-between gap-2'>
              <dt className='shrink-0 text-muted-foreground'>{t('core.name')}</dt>
              <dd className='min-w-0 text-right font-mono wrap-break-word text-muted-foreground'>{coreVersion}</dd>
            </div>
          )}
        </dl>
      )}

      <div className={cn('flex gap-1.5', collapsed && 'flex-col')}>
        <ThemeSwitch vertical={collapsed} />
        <LanguageSwitch vertical={collapsed} />
      </div>

      <div className={cn('flex flex-col gap-0.5 empty:hidden', collapsed && 'items-center')}>
        <AuthLogout collapsed={collapsed} />
      </div>
    </>
  );
}
