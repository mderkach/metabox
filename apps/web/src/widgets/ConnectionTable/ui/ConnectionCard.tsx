import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { ConnectionRow as ConnectionRowModel } from '@entities/Connection';
import { cn } from '@shared/lib/utils';

import { CONNECTION_TABLE_NS } from '../i18n/ConnectionTable.namespace.generated';
import { toCardLines, type CardLine } from './ConnectionCard.lib';
import { CELL } from './ConnectionCells';
import { CONNECTION_FIELD, type ConnectionCell } from './ConnectionColumns';
import { ConnectionRowActions } from './ConnectionRowActions';

function ConnectionCardLine({
  line,
  connection,
  now,
}: {
  line: CardLine;
  connection: ConnectionRowModel;
  now: number;
}) {
  const { t } = useTranslation(CONNECTION_TABLE_NS);

  return (
    <dl className='flex min-w-0 items-baseline gap-1.5'>
      {line.cells.map(({ id, label }, index) => {
        const Cell = CELL[id];
        const isAction = id === CONNECTION_FIELD.Action && line.cells.length > 1;

        return (
          <div key={id} className={cn('flex items-baseline', isAction ? 'max-w-[60%] shrink-0' : 'min-w-0')}>
            <dt className='sr-only'>{t(label)}</dt>
            <dd className='flex min-w-0 items-baseline gap-1.5'>
              {index > 0 && (
                <span aria-hidden className='shrink-0 text-xs text-muted-foreground'>
                  {line.separator}
                </span>
              )}
              <Cell connection={connection} now={now} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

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
  const { route, lines, traffic } = useMemo(() => toCardLines(cells), [cells]);

  return (
    <div
      role='listitem'
      className={cn(
        'relative flex flex-col gap-1 border-b border-border px-4 py-2.5',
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

      {route !== null && <ConnectionCardLine line={route} connection={connection} now={now} />}

      {(lines.length > 0 || traffic.length > 0) && (
        <div className='flex min-w-0 items-end gap-3'>
          <div className='flex min-w-0 grow flex-col gap-1'>
            {lines.map((line) => (
              <ConnectionCardLine key={line.place} line={line} connection={connection} now={now} />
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
      )}
    </div>
  );
}

export const ConnectionCard = memo(ConnectionCardProto);
