import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { OutboundMetadataMap, ProviderNodeChange, ProxyProvider } from '@entities/Proxy';
import { ProxyProviderUpdate } from '@features/Proxy/ProxyProviderUpdate';
import { formatBytes, formatDate } from '@shared/lib/format';
import { Button } from '@shared/ui';

import { PROXIES_NS } from '../i18n/Proxies.namespace.generated';
import type { ResolvedInventoryServer } from '../model/Proxies.inventory';
import type { ProxiesLinks } from '../model/Proxies.links';
import { ProxiesProviderUpdatedAt } from './ProxiesProviderUpdatedAt';
import { ProxyInventoryServerRow } from './ProxyInventoryServerRow';
import { ProxyProviderNodeDrop } from './ProxyProviderNodeDrop';
import { ProxyProviderNodes } from './ProxyProviderNodes';

const VISIBLE_SERVER_LIMIT = 6;

export function ProxyProviderRow({
  provider,
  change,
  now,
  servers,
  metadata,
  links,
  simpleAvailable,
}: {
  provider: ProxyProvider;
  change: ProviderNodeChange;
  now: number;
  servers: readonly ResolvedInventoryServer[];
  metadata: OutboundMetadataMap | undefined;
  links?: ProxiesLinks | undefined;
  simpleAvailable: boolean;
}) {
  const { t } = useTranslation(PROXIES_NS);
  const [expanded, setExpanded] = useState(false);
  const { usage, expiresAt } = provider;
  const hiddenCount = servers.length > VISIBLE_SERVER_LIMIT ? servers.length - VISIBLE_SERVER_LIMIT : 0;
  const visibleServers = expanded || hiddenCount === 0 ? servers : servers.slice(0, VISIBLE_SERVER_LIMIT);

  return (
    <li className='flex flex-col gap-2 px-(--card-spacing) py-2.5'>
      <div className='flex items-center gap-3'>
        <div className='min-w-0 grow'>
          <p className='truncate text-sm font-medium'>{provider.name}</p>
          <p className='flex flex-wrap gap-x-3 text-xs text-muted-foreground'>
            <ProxyProviderNodes change={change} />
            <ProxiesProviderUpdatedAt update={provider.update} now={now} />
            {usage !== null && (
              <span className='tabular-nums'>
                {usage.total > 0
                  ? t('providers.usage', { used: formatBytes(usage.used), total: formatBytes(usage.total) })
                  : t('providers.usageUnlimited', { used: formatBytes(usage.used) })}
              </span>
            )}
            {expiresAt !== null && (
              <time dateTime={expiresAt.toISOString()} className='tabular-nums'>
                {t('providers.expires', { date: formatDate(expiresAt) })}
              </time>
            )}
          </p>
        </div>
        <ProxyProviderUpdate name={provider.name} />
      </div>
      <ProxyProviderNodeDrop change={change} />
      {servers.length > 0 && (
        <div className='border-t border-border/50 pt-1'>
          <ul className='divide-y divide-border/50'>
            {visibleServers.map((server) => (
              <ProxyInventoryServerRow
                key={server.tag}
                server={server}
                metadata={metadata}
                links={links}
                simpleAvailable={simpleAvailable}
                nested
              />
            ))}
          </ul>
          {hiddenCount > 0 && (
            <Button
              variant='link'
              size='xs'
              aria-expanded={expanded}
              onClick={() => {
                setExpanded((current) => !current);
              }}
              className='h-auto px-3 py-1 text-xs'
            >
              {expanded ? t('providers.showLess') : t('providers.showMore', { count: hiddenCount })}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
