import { ConnectionRuleText } from '@entities/Connection';

import type { ConnectionCellProps } from './ConnectionColumns';

export function ConnectionRuleCell({ connection }: ConnectionCellProps) {
  return (
    <span className='block truncate text-xs'>
      <ConnectionRuleText rule={connection.rule} />
    </span>
  );
}
