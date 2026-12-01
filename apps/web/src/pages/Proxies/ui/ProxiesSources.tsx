import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { useProviderNodeChanges, type OutboundMetadataMap, type ProxyProvider } from '@entities/Proxy';
import { CARD_FLUSH, Card, QueryFailure, SURFACE, SkeletonRows } from '@shared/ui';

import { PROXIES_NS } from '../i18n/Proxies.namespace.generated';
import { useMinuteClock } from '../lib/Proxies.lib';
import type { ProxiesInventory } from '../model/Proxies.inventory';
import type { ProxiesLinks } from '../model/Proxies.links';
import { ProxiesManualSources } from './ProxiesManualSources';
import { ProxiesSection } from './ProxiesSection';
import { ProxiesUnknownSources } from './ProxiesUnknownSources';
import { ProxyProviderRow } from './ProxyProviderRow';

export function ProxiesSources({
  inventory,
  providersQuery,
  configQuery,
  providers,
  metadata,
  links,
  simpleAvailable,
}: {
  inventory: ProxiesInventory;
  providersQuery: UseQueryResult<readonly ProxyProvider[]>;
  configQuery: UseQueryResult<unknown>;
  providers: readonly ProxyProvider[] | undefined;
  metadata: OutboundMetadataMap | undefined;
  links?: ProxiesLinks | undefined;
  simpleAvailable: boolean;
}) {
  const { t } = useTranslation(PROXIES_NS);
  const toNodeChange = useProviderNodeChanges(providers);
  const now = useMinuteClock();
  const hasProvidersSection =
    providersQuery.isPending || providersQuery.isLoadingError || inventory.providers.length > 0;

  return (
    <ProxiesSection title={t('sources.title')}>
      <div className='flex flex-col gap-4'>
        {inventory.membershipCompleteness === 'incomplete' && (
          <p className='text-xs text-signal-warn'>{t('sources.membershipIncompleteBanner')}</p>
        )}
        {hasProvidersSection && (
          <div className='flex flex-col gap-2'>
            <h3 className='text-sm font-semibold text-foreground'>{t('providers.title')}</h3>

            {providersQuery.isPending && <SkeletonRows className={SURFACE} />}

            {providersQuery.isLoadingError && <QueryFailure messageKey='source.providers' query={providersQuery} />}

            {inventory.providers.length > 0 && (
              <Card className={CARD_FLUSH}>
                <ul className='divide-y divide-border'>
                  {inventory.providers.map(({ provider, servers }) => (
                    <ProxyProviderRow
                      key={provider.name}
                      provider={provider}
                      change={toNodeChange(provider)}
                      now={now}
                      servers={servers}
                      metadata={metadata}
                      links={links}
                      simpleAvailable={simpleAvailable}
                    />
                  ))}
                </ul>
              </Card>
            )}
          </div>
        )}

        <ProxiesManualSources
          status={inventory.manual.status}
          servers={inventory.manual.servers}
          configQuery={configQuery}
          metadata={metadata}
          links={links}
          simpleAvailable={simpleAvailable}
        />

        <ProxiesUnknownSources
          servers={inventory.unknown}
          metadata={metadata}
          links={links}
          simpleAvailable={simpleAvailable}
        />
      </div>
    </ProxiesSection>
  );
}
