import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { OutboundMetadataMap, ProviderNodeChange, ProxyProvider } from '@entities/Proxy';
import { ProxyProviderUpdate } from '@features/Proxy/ProxyProviderUpdate';
import { formatBytes, formatDate } from '@shared/lib/format';
import { Button, CARD_FLUSH, CARD_TITLE, Card } from '@shared/ui';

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
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const { usage, expiresAt } = provider;
  const hiddenCount = servers.length > VISIBLE_SERVER_LIMIT ? servers.length - VISIBLE_SERVER_LIMIT : 0;
  const visibleServers = expanded || hiddenCount === 0 ? servers : servers.slice(0, VISIBLE_SERVER_LIMIT);

  return (
    <Card className={CARD_FLUSH}>
      <header className='grid grid-cols-[minmax(0,1fr)] items-start gap-1.5 border-b border-border px-(--card-spacing) py-3'>
        <h4 className={`${CARD_TITLE} font-mono wrap-anywhere text-foreground`}>{provider.name}</h4>
        <p className='flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground'>
          <span>{t('providers.badge')}</span>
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
        <div className='justify-self-start pt-0.5'>
          <ProxyProviderUpdate name={provider.name} />
        </div>
      </header>

      {change.drop !== 'none' && (
        <div className='border-b border-border px-(--card-spacing) py-2'>
          <ProxyProviderNodeDrop change={change} />
        </div>
      )}

      {servers.length > 0 && (
        <div>
          <ul id={listId} className='divide-y divide-border'>
            {visibleServers.map((server) => (
              <ProxyInventoryServerRow
                key={server.tag}
                server={server}
                metadata={metadata}
                links={links}
                simpleAvailable={simpleAvailable}
              />
            ))}
          </ul>
          {hiddenCount > 0 && (
            <div className='border-t border-border px-(--card-spacing) py-1.5'>
              <Button
                variant='link'
                size='xs'
                aria-expanded={expanded}
                aria-controls={listId}
                onClick={() => {
                  setExpanded((current) => !current);
                }}
                className='h-auto px-0 py-0.5 text-xs'
              >
                {expanded ? t('providers.showLess') : t('providers.showMore', { count: hiddenCount })}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
