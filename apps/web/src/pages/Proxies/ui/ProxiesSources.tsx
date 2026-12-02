import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { useProviderNodeChanges, type OutboundMetadataMap, type ProxyProvider } from '@entities/Proxy';
import { QueryFailure, SURFACE, SkeletonRows } from '@shared/ui';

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
      <div className='flex flex-col gap-3'>
        {inventory.membershipCompleteness === 'incomplete' && (
          <p className='max-w-help-text text-xs text-pretty text-signal-warn'>
            {t('sources.membershipIncompleteBanner')}
          </p>
        )}

        {hasProvidersSection && <h3 className='sr-only'>{t('providers.title')}</h3>}

        {providersQuery.isPending && <SkeletonRows className={SURFACE} />}

        {providersQuery.isLoadingError && <QueryFailure messageKey='source.providers' query={providersQuery} />}

        <div className='grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3'>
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
      </div>
    </ProxiesSection>
  );
}
