import { ArrowUpCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { SCHEMA_DRIFT, SCHEMA_VERSION, schemaDrift } from '@entities/Daemon';
import { hasCoreUpdate, hasPanelUpdate, type UpdatesState } from '@entities/Update';
import { cn } from '@shared/lib/utils';
import { PENDING_REVEAL, Skeleton, TABLE_HEADER } from '@shared/ui';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';

function VersionCell({
  value,
  pending,
  updatable,
  checked,
}: {
  value: string | undefined;
  pending: boolean;
  updatable: boolean;
  checked: boolean;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);

  if (pending) {
    return <Skeleton aria-hidden='true' className={cn('h-4 w-24', PENDING_REVEAL)} />;
  }

  if (value === undefined || value === '') {
    return <span className='font-mono text-xs text-muted-foreground'>—</span>;
  }

  return (
    <span className='inline-flex flex-wrap items-center gap-1.5 font-mono text-xs wrap-anywhere'>
      <span className={cn(updatable && 'font-medium text-primary')}>{value}</span>
      {updatable && (
        <span className='inline-flex items-center gap-1 font-sans text-xs text-primary'>
          <ArrowUpCircle aria-hidden='true' className='size-3.5 shrink-0' />
          <span className='sr-only'>{t('status.updateAvailable')}</span>
        </span>
      )}
      {!updatable && checked && (
        <span className='inline-flex items-center gap-1 font-sans text-xs text-signal-ok'>
          <CheckCircle2 aria-hidden='true' className='size-3.5 shrink-0' />
          <span className='sr-only'>{t('status.upToDate')}</span>
        </span>
      )}
    </span>
  );
}

export function UpdateSystemVersions({
  updates,
  pending,
  installedPanelFallback,
  installedCoreFallback,
  configPath,
}: {
  updates: UpdatesState | undefined;
  pending: boolean;
  installedPanelFallback: string | undefined;
  installedCoreFallback: string | undefined;
  configPath: string | null;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const installedPanel = updates?.installedMetabox ?? installedPanelFallback;
  const installedCore = updates?.installedCore ?? installedCoreFallback;
  const latestPanel = updates?.metabox?.latest;
  const latestCore = updates?.core?.latest;
  const checked = updates?.checkedAt !== undefined;
  const panelUpdatable = updates !== undefined && hasPanelUpdate(updates);
  const coreUpdatable = updates !== undefined && hasCoreUpdate(updates);
  const drift = schemaDrift(installedCore);

  return (
    <div className='flex flex-col gap-3'>
      <div className='overflow-x-auto'>
        <table className='w-full border-collapse text-sm'>
          <thead>
            <tr className='border-b border-border text-left'>
              <th scope='col' className={cn(TABLE_HEADER, 'py-1.5 pr-3 font-medium')}>
                {t('columns.component')}
              </th>
              <th scope='col' className={cn(TABLE_HEADER, 'px-3 py-1.5 font-medium')}>
                {t('columns.installed')}
              </th>
              <th scope='col' className={cn(TABLE_HEADER, 'py-1.5 pl-3 font-medium')}>
                {t('columns.latest')}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className='border-b border-border'>
              <th scope='row' className='py-2 pr-3 text-left font-normal text-muted-foreground'>
                {t('rows.panel')}
              </th>
              <td className='px-3 py-2 font-mono text-xs wrap-anywhere'>
                {pending ? (
                  <Skeleton aria-hidden='true' className={cn('h-4 w-20', PENDING_REVEAL)} />
                ) : (
                  (installedPanel ?? '—')
                )}
              </td>
              <td className='py-2 pl-3'>
                <VersionCell value={latestPanel} pending={pending} updatable={panelUpdatable} checked={checked} />
              </td>
            </tr>
            <tr className='border-b border-border'>
              <th scope='row' className='py-2 pr-3 text-left font-normal text-muted-foreground'>
                {t('rows.core')}
              </th>
              <td className='px-3 py-2 font-mono text-xs wrap-anywhere'>
                {pending ? (
                  <Skeleton aria-hidden='true' className={cn('h-4 w-28', PENDING_REVEAL)} />
                ) : (
                  (installedCore ?? '—')
                )}
              </td>
              <td className='py-2 pl-3'>
                <VersionCell value={latestCore} pending={pending} updatable={coreUpdatable} checked={checked} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <dl className='text-sm'>
        <div className='grid grid-cols-[minmax(0,3fr)_minmax(0,5fr)] gap-4 py-1.5'>
          <dt className='min-w-0 wrap-anywhere text-muted-foreground'>{t('rows.schema')}</dt>
          <dd className='min-w-0 font-mono text-xs wrap-anywhere'>
            <span>{SCHEMA_VERSION}</span>
            {drift !== SCHEMA_DRIFT.None && installedCore !== undefined && (
              <span className='mt-1 flex items-start gap-1.5 font-sans text-xs text-muted-foreground'>
                {drift === SCHEMA_DRIFT.Newer ? (
                  <Info aria-hidden='true' className='mt-0.5 size-3.5 shrink-0' />
                ) : (
                  <TriangleAlert aria-hidden='true' className='mt-0.5 size-3.5 shrink-0 text-signal-warn' />
                )}
                <span>{t(`drift.${drift}`, { schema: SCHEMA_VERSION, binary: installedCore })}</span>
              </span>
            )}
          </dd>
        </div>
        <div className='grid grid-cols-[minmax(0,3fr)_minmax(0,5fr)] gap-4 border-t border-border py-1.5'>
          <dt className='min-w-0 wrap-anywhere text-muted-foreground'>{t('rows.config')}</dt>
          <dd className='min-w-0 font-mono text-xs wrap-anywhere'>
            {configPath ?? <Skeleton aria-hidden='true' className={cn('h-4 w-24', PENDING_REVEAL)} />}
          </dd>
        </div>
      </dl>
    </div>
  );
}
