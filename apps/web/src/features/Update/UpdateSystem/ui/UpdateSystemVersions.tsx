import { Info, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { SCHEMA_DRIFT, SCHEMA_VERSION, schemaDrift } from '@entities/Daemon';
import { hasCoreUpdate, hasPanelUpdate, type UpdatesState } from '@entities/Update';
import { cn } from '@shared/lib/utils';
import { PENDING_REVEAL, Skeleton, TABLE_HEADER } from '@shared/ui';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { normalizeVersion } from '../lib/UpdateSystem.format';
import { UpdateSystemVersionCell } from './UpdateSystemVersionCell';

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
  const installedCore =
    updates?.installedCore !== undefined && updates.installedCore !== ''
      ? updates.installedCore
      : installedCoreFallback;
  const latestPanel = updates?.metabox?.latest;
  const latestCore = updates?.core?.latest;
  const checked = updates?.checkedAt !== undefined;
  const panelUpdatable = updates !== undefined && hasPanelUpdate(updates);
  const coreUpdatable = updates !== undefined && hasCoreUpdate(updates);
  const drift = schemaDrift(installedCore);
  const installedPanelLabel =
    installedPanel !== undefined && installedPanel !== '' ? normalizeVersion(installedPanel) : '—';
  const installedCoreLabel =
    installedCore !== undefined && installedCore !== '' ? normalizeVersion(installedCore) : '—';

  return (
    <div className='flex flex-col gap-3'>
      <div
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrollable region must be keyboard-focusable
        tabIndex={0}
        role='region'
        aria-label={t('title')}
        className='overflow-x-auto focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'
      >
        <table className='w-full min-w-[19.25rem] table-fixed border-collapse text-sm'>
          <colgroup>
            <col className='w-1/3' />
            <col className='w-3/8' />
            <col className='w-7/24' />
          </colgroup>
          <thead>
            <tr className='border-b border-border text-left'>
              <th scope='col' className={cn(TABLE_HEADER, 'py-1.5 pr-3 font-medium')}>
                {t('columns.component')}
              </th>
              <th scope='col' className={cn(TABLE_HEADER, 'py-1.5 pr-2 pl-3 font-medium')}>
                {t('columns.installed')}
              </th>
              <th scope='col' className={cn(TABLE_HEADER, 'py-1.5 pl-2 font-medium')}>
                {t('columns.latest')}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className='border-b border-border'>
              <th scope='row' className='py-2 pr-3 text-left font-normal text-muted-foreground'>
                {t('rows.panel')}
              </th>
              <td className='py-2 pr-2 pl-3 font-mono text-xs wrap-anywhere'>
                {pending ? (
                  <Skeleton aria-hidden='true' className={cn('h-4 w-20', PENDING_REVEAL)} />
                ) : (
                  installedPanelLabel
                )}
              </td>
              <td className='py-2 pl-2'>
                <UpdateSystemVersionCell
                  value={latestPanel}
                  pending={pending}
                  updatable={panelUpdatable}
                  checked={checked}
                />
              </td>
            </tr>
            <tr className='border-b border-border'>
              <th scope='row' className='py-2 pr-3 text-left font-normal text-muted-foreground'>
                {t('rows.core')}
              </th>
              <td className='py-2 pr-2 pl-3 font-mono text-xs wrap-anywhere'>
                {pending ? (
                  <Skeleton aria-hidden='true' className={cn('h-4 w-28', PENDING_REVEAL)} />
                ) : (
                  installedCoreLabel
                )}
              </td>
              <td className='py-2 pl-2'>
                <UpdateSystemVersionCell
                  value={latestCore}
                  pending={pending}
                  updatable={coreUpdatable}
                  checked={checked}
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <dl className='text-sm'>
        <div className='grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] py-1.5'>
          <dt className='min-w-0 pr-3 wrap-anywhere text-muted-foreground'>{t('rows.schema')}</dt>
          <dd className='min-w-0 pl-3 font-mono text-xs wrap-anywhere'>
            <span>{SCHEMA_VERSION}</span>
            {drift !== SCHEMA_DRIFT.None && installedCore !== undefined && (
              <span className='mt-1 flex items-start gap-1.5 font-sans text-xs text-muted-foreground'>
                {drift === SCHEMA_DRIFT.Newer ? (
                  <Info aria-hidden='true' className='mt-0.5 size-3.5 shrink-0' />
                ) : (
                  <TriangleAlert aria-hidden='true' className='mt-0.5 size-3.5 shrink-0 text-signal-warn' />
                )}
                <span>{t(`drift.${drift}`, { schema: SCHEMA_VERSION, binary: normalizeVersion(installedCore) })}</span>
              </span>
            )}
          </dd>
        </div>
        <div className='grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] border-t border-border py-1.5'>
          <dt className='min-w-0 pr-3 wrap-anywhere text-muted-foreground'>{t('rows.config')}</dt>
          <dd className='min-w-0 pl-3 font-mono text-xs wrap-anywhere'>
            {configPath ?? <Skeleton aria-hidden='true' className={cn('h-4 w-24', PENDING_REVEAL)} />}
          </dd>
        </div>
      </dl>
    </div>
  );
}
