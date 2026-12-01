import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { OutboundMetadataMap } from '@entities/Proxy';
import { CARD_FLUSH, Card, QueryFailure, SURFACE, SkeletonRows } from '@shared/ui';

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
    <div className='flex flex-col gap-2'>
      <h3 className='text-sm font-semibold text-foreground'>{t('sources.manualTitle')}</h3>

      {status === 'pending' && <SkeletonRows className={SURFACE} />}

      {status === 'unavailable' &&
        (configQuery.isLoadingError ? (
          <QueryFailure messageKey='source.config' query={configQuery} />
        ) : (
          <p className='text-xs text-muted-foreground'>{t('sources.manualUnavailable')}</p>
        ))}

      {status === 'ready' && servers.length === 0 && (
        <p className='text-xs text-muted-foreground'>{t('sources.manualEmpty')}</p>
      )}

      {status === 'ready' && servers.length > 0 && (
        <Card className={CARD_FLUSH}>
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
        </Card>
      )}
    </div>
  );
}
