import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { OutboundMetadataMap } from '@entities/Proxy';
import { CARD_FLUSH, CARD_TITLE, Card, QueryFailure, SkeletonRows } from '@shared/ui';

import { PROXIES_NS } from '../i18n/Proxies.namespace.generated';
import type { ResolvedInventoryServer, SourceLoadStatus } from '../model/Proxies.inventory';
import type { ProxiesLinks } from '../model/Proxies.links';
import { ProxyInventoryServerRow } from './ProxyInventoryServerRow';

export function ProxiesManualSources({
  status,
  servers,
  configQuery,
  metadata,
  links,
  simpleAvailable,
}: {
  status: SourceLoadStatus;
  servers: readonly ResolvedInventoryServer[];
  configQuery: UseQueryResult<unknown>;
  metadata: OutboundMetadataMap | undefined;
  links?: ProxiesLinks | undefined;
  simpleAvailable: boolean;
}) {
  const { t } = useTranslation(PROXIES_NS);

  return (
    <Card className={CARD_FLUSH}>
      <header className='border-b border-border px-(--card-spacing) py-3'>
        <h3 className={CARD_TITLE}>{t('sources.manualTitle')}</h3>
      </header>

      {status === 'pending' && (
        <div className='p-(--card-spacing)'>
          <SkeletonRows className='p-0' />
        </div>
      )}

      {status === 'unavailable' && (
        <div className='p-(--card-spacing)'>
          {configQuery.isLoadingError ? (
            <QueryFailure messageKey='source.config' query={configQuery} />
          ) : (
            <p className='text-xs text-muted-foreground'>{t('sources.manualUnavailable')}</p>
          )}
        </div>
      )}

      {status === 'ready' && servers.length === 0 && (
        <p className='px-(--card-spacing) py-3 text-xs text-muted-foreground'>{t('sources.manualEmpty')}</p>
      )}

      {status === 'ready' && servers.length > 0 && (
        <ul className='divide-y divide-border'>
          {servers.map((server) => (
            <ProxyInventoryServerRow
              key={server.tag}
              server={server}
              metadata={metadata}
              links={links}
              simpleAvailable={simpleAvailable}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}
