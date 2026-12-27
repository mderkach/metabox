import { useTranslation } from 'react-i18next';

import { toServerDisplayType, type OutboundMetadataMap } from '@entities/Proxy';

import { PROXIES_NS } from '../i18n/Proxies.namespace.generated';
import type { ResolvedInventoryServer } from '../model/Proxies.inventory';
import type { ProxiesLinks } from '../model/Proxies.links';
import { ProxiesInventoryLink } from './ProxiesInventoryLink';

export function ProxyInventoryServerRow({
  server,
  metadata,
  links,
  simpleAvailable,
}: {
  server: ResolvedInventoryServer;
  metadata: OutboundMetadataMap | undefined;
  links?: ProxiesLinks | undefined;
  simpleAvailable: boolean;
}) {
  const { t } = useTranslation(PROXIES_NS);
  const label = metadata?.get(server.tag)?.label;
  const { membership } = server;
  const displayName = label === undefined ? server.tag : `${label} (${server.tag})`;
  const hasDirectRuleUse =
    (membership.status === 'outsideAllGroups' || membership.status === 'unknown') && membership.directRuleCount > 0;
  const directRulesText = hasDirectRuleUse
    ? t('sources.usedByRules', { count: membership.directRuleCount })
    : undefined;

  const groupLabel = (groupTag: string) => {
    const custom = metadata?.get(groupTag)?.label;
    return custom === undefined ? groupTag : `${custom} (${groupTag})`;
  };

  return (
    <li className='flex flex-col gap-1 px-(--card-spacing) py-2'>
      <div className='min-w-0'>
        <div className='flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5'>
          <ProxiesInventoryLink
            link={server.inRuntimeProxies ? links?.proxy(server.tag) : undefined}
            ariaLabel={t('sources.highlightServer', { server: displayName })}
            className='text-xs font-medium'
          >
            <span className='font-mono wrap-anywhere'>{server.tag}</span>
          </ProxiesInventoryLink>
          {label !== undefined && <span className='text-xs wrap-anywhere text-muted-foreground'>{`(${label})`}</span>}
          {server.type !== null && server.type !== '' && (
            <span className='text-xs text-muted-foreground'>{toServerDisplayType(server.type)}</span>
          )}
        </div>
        {server.sourceReason !== undefined && (
          <p className='text-xs text-signal-warn'>{t(`sources.reason.${server.sourceReason}`)}</p>
        )}
      </div>

      <div className='flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground'>
        {(membership.status === 'known' || membership.status === 'partial') && (
          <>
            <span>{t('sources.inGroups')}</span>
            <ul className='flex flex-wrap items-baseline gap-x-2 gap-y-0.5'>
              {membership.directGroups.map((groupTag) => {
                const name = groupLabel(groupTag);
                return (
                  <li key={groupTag}>
                    <ProxiesInventoryLink
                      link={links?.proxy(groupTag)}
                      ariaLabel={t('sources.highlightGroup', { group: name })}
                      className={metadata?.get(groupTag)?.label === undefined ? 'font-mono' : undefined}
                    >
                      <span className='wrap-anywhere'>{name}</span>
                    </ProxiesInventoryLink>
                  </li>
                );
              })}
              {membership.indirectGroups.map((entry) => {
                const parentName = groupLabel(entry.group);
                const viaName = groupLabel(entry.via);
                const viaText = t('sources.viaGroup', { group: parentName, via: viaName });
                return (
                  <li key={`${entry.group}:${entry.via}`}>
                    <ProxiesInventoryLink
                      link={links?.proxy(entry.group)}
                      ariaLabel={t('sources.highlightGroup', { group: viaText })}
                    >
                      <span className='wrap-anywhere'>{viaText}</span>
                    </ProxiesInventoryLink>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {membership.status === 'outsideAllGroups' && <span>{t('sources.outsideGroups')}</span>}
        {membership.status === 'unknown' && <span>{t('sources.membershipUnknown')}</span>}

        {directRulesText !== undefined && (
          <ProxiesInventoryLink
            link={links?.rules(server.tag, simpleAvailable)}
            ariaLabel={t('sources.usedByRulesLink', { rules: directRulesText, server: displayName })}
          >
            <span>{directRulesText}</span>
          </ProxiesInventoryLink>
        )}

        {(membership.status === 'outsideAllGroups' || membership.status === 'unknown') &&
          membership.directFinalRoute && (
            <ProxiesInventoryLink
              link={links?.finalRoute()}
              ariaLabel={t('sources.usedByFinalRouteLink', { target: t('sources.usedByFinalRoute') })}
            >
              <span>{t('sources.usedByFinalRoute')}</span>
            </ProxiesInventoryLink>
          )}
      </div>
    </li>
  );
}
