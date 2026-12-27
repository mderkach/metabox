import { TriangleAlert } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';

import { NODE_DROP, type ProviderNodeChange } from '@entities/Proxy';
import { cn } from '@shared/lib/utils';

import { PROXIES_NS } from '../i18n/Proxies.namespace.generated';

/**
 * Advisory warning when a subscription shrunk (the core already replaced the set).
 * Keeps an empty status region mounted so only post-update drops are announced to screen readers.
 */
export function ProxyProviderNodeDrop({ change }: { change: ProviderNodeChange }) {
  const { t } = useTranslation(PROXIES_NS);
  const empty = change.drop === NODE_DROP.Empty;

  return (
    <p
      role='status'
      className={cn(
        'flex items-start gap-1.5 text-xs text-pretty empty:hidden',
        empty ? 'text-signal-bad' : 'text-signal-warn'
      )}
    >
      {change.drop !== NODE_DROP.None && <TriangleAlert className='mt-px size-3.5 shrink-0' aria-hidden='true' />}
      {change.drop !== NODE_DROP.None && (
        <span>
          {empty || change.before === null ? (
            <Trans t={t} i18nKey='providers.dropEmpty' components={{ code: <code className='font-mono' /> }} />
          ) : (
            t('providers.dropCollapsed', { count: change.before, after: change.after })
          )}
        </span>
      )}
    </p>
  );
}
