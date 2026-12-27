import { useTranslation } from 'react-i18next';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui';

import { CONNECTION_TABLE_NS } from '../i18n/ConnectionTable.namespace.generated';
import { type RefreshInterval } from '../lib';
import { toInterval, REFRESH_OPTIONS } from '../lib/ConnectionTable.interval';

/** View-level refresh interval selector (uses string values because `Select` requires strings). */
export function ConnectionRefreshSelect({
  interval,
  onIntervalChange,
}: {
  interval: RefreshInterval;
  onIntervalChange: (interval: RefreshInterval) => void;
}) {
  const { t } = useTranslation(CONNECTION_TABLE_NS);
  // Without `items` the trigger prints the value itself — milliseconds instead of a label.
  const items = REFRESH_OPTIONS.map((option) => ({ value: String(option.interval), label: t(option.label) }));

  return (
    <Select
      items={items}
      value={String(interval)}
      onValueChange={(value: string | null) => {
        onIntervalChange(toInterval(value));
      }}
    >
      <SelectTrigger size='sm' className='w-20' aria-label={t('refresh.label')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {REFRESH_OPTIONS.map((option) => (
          <SelectItem key={option.interval} value={String(option.interval)}>
            {t(option.label)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
