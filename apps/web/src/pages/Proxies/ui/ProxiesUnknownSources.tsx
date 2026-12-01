import { useTranslation } from 'react-i18next';

import type { OutboundMetadataMap } from '@entities/Proxy';
import { CARD_FLUSH, CARD_TITLE, Card } from '@shared/ui';

import { PROXIES_NS } from '../i18n/Proxies.namespace.generated';
import type { ResolvedInventoryServer } from '../model/Proxies.inventory';
import type { ProxiesLinks } from '../model/Proxies.links';
import { ProxyInventoryServerRow } from './ProxyInventoryServerRow';

export function ProxiesUnknownSources({
  servers,
  metadata,
  links,
  simpleAvailable,
}: {
  servers: readonly ResolvedInventoryServer[];
  metadata: OutboundMetadataMap | undefined;
  links?: ProxiesLinks | undefined;
  simpleAvailable: boolean;
}) {
  const { t } = useTranslation(PROXIES_NS);

  if (servers.length === 0) return null;

  return (
    <Card className={CARD_FLUSH}>
      <header className='border-b border-border px-(--card-spacing) py-3'>
        <h3 className={CARD_TITLE}>{t('sources.unknownTitle')}</h3>
      </header>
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
  );
}
