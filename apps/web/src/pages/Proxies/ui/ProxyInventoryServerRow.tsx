import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import type { OutboundMetadataMap } from '@entities/Proxy';
import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';

import { PROXIES_NS } from '../i18n/Proxies.namespace.generated';
import type { ResolvedInventoryServer } from '../model/Proxies.inventory';
import type { ProxiesLinks } from '../model/Proxies.links';

function InventoryLink({
  link,
  ariaLabel,
  className,
  children,
}: {
  link?: (PageLink & { hash?: string }) | undefined;
  ariaLabel?: string;
  className?: string;
  children: React.ReactNode;
}) {
  if (link === undefined) {
    return <span className={className}>{children}</span>;
  }

  return (
    <Link
      {...link}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center rounded-sm text-foreground underline underline-offset-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11',
        className
      )}
    >
      {children}
    </Link>
  );
}

export function ProxyInventoryServerRow({
  server,
  metadata,
  links,
  simpleAvailable,
  nested = false,
}: {
  server: ResolvedInventoryServer;
  metadata: OutboundMetadataMap | undefined;
  links?: ProxiesLinks | undefined;
  simpleAvailable: boolean;
  nested?: boolean;
}) {
  const { t } = useTranslation(PROXIES_NS);
  const label = metadata?.get(server.tag)?.label;
  const { membership } = server;
  const displayName = label === undefined ? server.tag : `${label} (${server.tag})`;

  const groupLabel = (groupTag: string) => {
    const custom = metadata?.get(groupTag)?.label;
    return custom === undefined ? groupTag : `${custom} (${groupTag})`;
  };

  return (
    <li
      className={cn(
        'flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3',
        nested ? 'pl-3' : 'px-(--card-spacing)'
      )}
    >
      <div className='min-w-0 flex-1'>
        <div className='flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5'>
          <InventoryLink
            link={server.inRuntimeProxies ? links?.proxy(server.tag) : undefined}
            ariaLabel={t('sources.highlightServer', { server: displayName })}
            className='text-xs font-medium'
          >
            <span className='font-mono wrap-anywhere'>{server.tag}</span>
          </InventoryLink>
          {label !== undefined && <span className='text-xs wrap-anywhere text-muted-foreground'>{`(${label})`}</span>}
          {server.type !== null && server.type !== '' && (
            <span className='text-xs text-muted-foreground'>{server.type}</span>
          )}
        </div>
        {server.sourceReason !== undefined && (
          <p className='text-xs text-signal-warn'>{t(`sources.reason.${server.sourceReason}`)}</p>
        )}
      </div>

      <div className='flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground sm:justify-end'>
        {(membership.status === 'known' || membership.status === 'partial') && (
          <>
            <span>{t('sources.inGroups')}</span>
            <ul className='flex flex-wrap items-baseline gap-x-2 gap-y-0.5'>
              {membership.directGroups.map((groupTag) => {
                const name = groupLabel(groupTag);
                return (
                  <li key={groupTag}>
                    <InventoryLink
                      link={links?.proxy(groupTag)}
                      ariaLabel={t('sources.highlightGroup', { group: name })}
                      className={metadata?.get(groupTag)?.label === undefined ? 'font-mono' : undefined}
                    >
                      <span className='wrap-anywhere'>{name}</span>
                    </InventoryLink>
                  </li>
                );
              })}
              {membership.indirectGroups.map((entry) => {
                const parentName = groupLabel(entry.group);
                const viaName = groupLabel(entry.via);
                const viaText = t('sources.viaGroup', { group: parentName, via: viaName });
                return (
                  <li key={`${entry.group}:${entry.via}`}>
                    <InventoryLink
                      link={links?.proxy(entry.group)}
                      ariaLabel={t('sources.highlightGroup', { group: viaText })}
                    >
                      <span className='wrap-anywhere'>{viaText}</span>
                    </InventoryLink>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {membership.status === 'outsideAllGroups' && <span>{t('sources.outsideGroups')}</span>}
        {membership.status === 'unknown' && <span>{t('sources.membershipUnknown')}</span>}

        {(membership.status === 'outsideAllGroups' || membership.status === 'unknown') &&
          membership.directRuleCount > 0 &&
          (() => {
            const rulesText = t('sources.usedByRules', { count: membership.directRuleCount });
            return (
              <InventoryLink
                link={links?.rules(server.tag, simpleAvailable)}
                ariaLabel={t('sources.usedByRulesLink', { rules: rulesText, server: displayName })}
              >
                <span>{rulesText}</span>
              </InventoryLink>
            );
          })()}

        {(membership.status === 'outsideAllGroups' || membership.status === 'unknown') &&
          membership.directFinalRoute && (
            <InventoryLink
              link={links?.finalRoute()}
              ariaLabel={t('sources.usedByFinalRouteLink', { target: t('sources.usedByFinalRoute') })}
            >
              <span>{t('sources.usedByFinalRoute')}</span>
            </InventoryLink>
          )}
      </div>
    </li>
  );
}
