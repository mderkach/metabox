import { Link } from '@tanstack/react-router';
import { Ellipsis, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SCHEMA_DRIFT, SERVICE_STATUS, schemaDrift, useDaemonReachable, useServiceState } from '@entities/Daemon';
import { hasAnyUpdate, useUpdates } from '@entities/Update';
import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import { Button, SHEET_BOTTOM, Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from '@shared/ui';

import { APP_SIDEBAR_NS } from '../i18n/AppSidebar.namespace.generated';
import { useShellServiceStatus } from '../lib/AppSidebar.lib';
import type { SidebarNavigation } from '../model';
import { AppSidebarControls } from './AppSidebarControls';
import { SERVICE_LABEL, SERVICE_TONE } from './AppSidebarService';

const LINK_CLASS =
  'flex h-11 items-center gap-3 rounded-md px-2.5 text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/**
 * The "More" item of the bottom bar: sections that did not get a column, and the sidebar
 * footer — service state, theme and language — as a sheet
 * from the bottom. On a phone there is no room for them next to the sections, and they cannot be lost.
 */
export function AppSidebarMore({
  navigation,
  className,
  active,
  current,
}: {
  className: string;
  navigation: SidebarNavigation;
  active: string | null;
  current: boolean;
}) {
  const { t } = useTranslation(APP_SIDEBAR_NS);
  // The sheet is controlled: navigating to a section from it must close it.
  const [open, setOpen] = useState(false);
  const reachable = useDaemonReachable();
  const serviceState = useServiceState();
  const updatesQuery = useUpdates({ enabled: reachable, showError: false });
  const service = useShellServiceStatus();
  // Only a known stop or failure is marked: an unread state is not news, and a silent daemon has its banner.
  const down = service === null || service === SERVICE_STATUS.Running ? null : service;
  const olderDrift = reachable && schemaDrift(serviceState.data?.binary) === SCHEMA_DRIFT.Older;
  const updateAvailable = reachable && updatesQuery.data !== undefined && hasAnyUpdate(updatesQuery.data);

  let badgeTone: string | null = null;
  if (down !== null) {
    badgeTone = SERVICE_TONE[down];
  } else if (olderDrift) {
    badgeTone = 'bg-signal-warn';
  } else if (updateAvailable) {
    badgeTone = 'bg-primary';
  }

  const statusParts: string[] = [];
  if (down !== null) statusParts.push(t(SERVICE_LABEL[down]));
  if (olderDrift) statusParts.push(t('drift.older'));
  if (updateAvailable) statusParts.push(t('more.updateAvailable'));

  const statusText = statusParts.length > 0 ? statusParts.join(', ') : null;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        className={className}
        data-current={current ? '' : undefined}
        aria-label={statusText === null ? undefined : t('more.withStatus', { status: statusText })}
      >
        <span className='relative'>
          <Ellipsis aria-hidden='true' className='size-5 shrink-0' />
          {badgeTone !== null && (
            <span
              aria-hidden='true'
              className={cn('absolute -top-0.5 -right-1 size-2.5 rounded-full ring-2 ring-sidebar', badgeTone)}
            />
          )}
        </span>
        <span className='max-w-full truncate'>{t('more.label')}</span>
      </SheetTrigger>
      <SheetContent
        side='bottom'
        showCloseButton={false}
        className={cn(SHEET_BOTTOM, 'max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto pb-[env(safe-area-inset-bottom)]')}
      >
        <header className='flex items-center justify-between gap-2 border-b border-border py-1.5 pr-1.5 pl-4'>
          <SheetTitle>{t('more.title')}</SheetTitle>
          {/* A button of our own instead of the built-in one: its caption is hardcoded in English. */}
          <SheetClose render={<Button variant='ghost' size='icon' className='size-11' />} aria-label={t('more.close')}>
            <X aria-hidden='true' />
          </SheetClose>
        </header>
        <nav aria-label={t('more.sections')} className='border-b border-border p-2'>
          <ul className='flex flex-col'>
            {navigation.items.map((item) =>
              item.more === true ? (
                <li key={item.key}>
                  <Link
                    to={item.to}
                    activeOptions={{ exact: true }}
                    aria-current={item.to === active ? 'page' : undefined}
                    className={cn(
                      LINK_CLASS,
                      item.to === active
                        ? 'bg-sidebar-accent font-medium'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                    onClick={() => {
                      setOpen(false);
                    }}
                  >
                    <item.icon aria-hidden='true' className='size-5 shrink-0' />
                    {t(item.key, { ns: SHARED_NS })}
                  </Link>
                </li>
              ) : null
            )}
          </ul>
        </nav>
        <div className='flex flex-col gap-3 p-4'>
          <AppSidebarControls collapsed={false} settingsTo={navigation.settings} configTo={navigation.simple} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
