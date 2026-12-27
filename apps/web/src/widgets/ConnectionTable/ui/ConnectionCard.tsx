import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { ConnectionRow as ConnectionRowModel } from '@entities/Connection';
import { cn } from '@shared/lib/utils';

import { CONNECTION_TABLE_NS } from '../i18n/ConnectionTable.namespace.generated';
import { toCardLines } from './ConnectionCard.lib';
import { CELL } from './ConnectionCells';
import { type ConnectionCell } from './ConnectionColumns';
import { ConnectionRowActions } from './ConnectionRowActions';

/**
 * Narrow-screen connection card reusing the table's cell renderers for formatting consistency,
 * with the required host as header, side-column volume/speed, and screen-reader field labels.
 */
function ConnectionCardProto({
  connection,
  cells,
  now,
  onClose,
  onExplain,
  selected,
  panelId,
}: {
  connection: ConnectionRowModel;
  cells: readonly ConnectionCell[];
  /** Time reference moment. Passed in from outside, otherwise the card would lie about freshness. */
  now: number;
  onClose: ((id: string, host: string) => void) | null;
  onExplain: ((id: string) => void) | null;
  selected: boolean;
  panelId?: string;
}) {
  const { t } = useTranslation(CONNECTION_TABLE_NS);
  const { lines, traffic } = useMemo(() => toCardLines(cells), [cells]);

  return (
    <div
      role='listitem'
      className={cn(
        'relative flex flex-col gap-1.5 border-b border-border px-4 py-2.5',
        selected && 'bg-selected before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-selected-edge'
      )}
    >
      <div className='flex min-w-0 items-center gap-2'>
        <dl className='min-w-0 grow'>
          <div>
            <dt className='sr-only'>{t('column.host')}</dt>
            <dd className='truncate font-mono text-sm font-medium' title={connection.host}>
              {connection.host}
            </dd>
          </div>
        </dl>
        <div className='flex shrink-0 items-center gap-2'>
          <ConnectionRowActions
            connection={connection}
            onClose={onClose}
            onExplain={onExplain}
            selected={selected}
            panelId={panelId}
          />
        </div>
      </div>

      <div className='flex min-w-0 gap-3'>
        <div className='flex min-w-0 grow flex-col gap-1'>
          {lines.map(({ place, separator, cells: lineCells }) => (
            <dl key={place} className='flex min-w-0 items-baseline gap-1.5'>
              {lineCells.map(({ id, label }, index) => {
                const Cell = CELL[id];

                return (
                  <div key={id} className='flex min-w-0 items-baseline'>
                    <dt className='sr-only'>{t(label)}</dt>
                    <dd className='flex min-w-0 items-baseline gap-1.5'>
                      {index > 0 && (
                        <span aria-hidden className='text-xs text-muted-foreground'>
                          {separator}
                        </span>
                      )}
                      <Cell connection={connection} now={now} />
                    </dd>
                  </div>
                );
              })}
            </dl>
          ))}
        </div>

        {traffic.length > 0 && (
          <dl className='flex shrink-0 gap-3 text-right'>
            {traffic.map(({ id, label }) => {
              const Cell = CELL[id];

              return (
                <div key={id}>
                  <dt className='sr-only'>{t(label)}</dt>
                  <dd>
                    <Cell connection={connection} now={now} />
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </div>
    </div>
  );
}

export const ConnectionCard = memo(ConnectionCardProto);
