import { Link } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config';
import { Button, CardFooter, ConfigFieldHelp } from '@shared/ui';

import { PROXY_GROUPS_NS } from '../i18n/ProxyGroups.namespace.generated';
import type { ProxyGroupUseItem, ProxyGroupUseState } from '../model/ProxyGroupDetails';

const VISIBLE_USE_LIMIT = 4;

const UNKNOWN_REASON_KEY = {
  configUnavailable: 'use.unknownConfigUnavailable',
  duplicateTag: 'use.unknownDuplicateTag',
  incompleteRuntime: 'use.unknownIncompleteRuntime',
} as const;

function toSettingText(t: TFunction<typeof PROXY_GROUPS_NS>, path: string, fallback: string) {
  switch (path) {
    case 'experimental.clash_api.external_ui_download_detour':
      return t('use.settingUiDownload');
    case 'route.default_domain_resolver':
      return t('use.settingDefaultResolver');
    case 'ntp.detour':
      return t('use.settingNtp');
    default:
      return fallback;
  }
}

const USE_LINK =
  'inline-flex items-center rounded-sm text-foreground underline underline-offset-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11';

function describeUseItem(
  t: TFunction<typeof PROXY_GROUPS_NS>,
  item: Exclude<ProxyGroupUseItem, { kind: 'setting' }>,
  groupName: string
) {
  switch (item.kind) {
    case 'rules': {
      const text = t('use.rules', { count: item.count });
      return {
        text,
        label: t('use.rulesLink', { rules: text, group: groupName }),
      };
    }
    case 'finalRoute': {
      const text = t('use.finalRoute');
      return {
        text,
        label: t('use.finalRouteLink', { target: text }),
      };
    }
    case 'group': {
      const display = item.label === undefined ? item.tag : `${item.label} (${item.tag})`;
      const text = t('use.group', { tag: display });
      return {
        text,
        label: t('use.groupLink', { group: text }),
      };
    }
    case 'ruleSet':
      return {
        text: t('use.ruleSet', { tag: item.tag }),
        label: t('use.ruleSetLink', { tag: item.tag }),
      };
    case 'provider': {
      const text = t('use.provider', { tag: item.tag });
      return {
        text,
        label: t('use.providerLink', { provider: text }),
      };
    }
    case 'dnsServer':
      return {
        text: t('use.dnsServer', { tag: item.tag }),
        label: t('use.dnsServerLink', { tag: item.tag }),
      };
    case 'dnsRule':
      return {
        text: t('use.dnsRule', { tag: item.tag }),
        label: t('use.dnsRuleLink', { tag: item.tag }),
      };
    case 'node':
      return {
        text: t('use.node', { tag: item.tag }),
        label: t('use.nodeLink', { tag: item.tag }),
      };
  }
}

function ProxyGroupUseEntry({ item, groupName }: { item: ProxyGroupUseItem; groupName: string }) {
  const { t } = useTranslation(PROXY_GROUPS_NS);
  if (item.kind === 'setting') return <ProxyGroupUseSetting item={item} />;

  const { text, label } = describeUseItem(t, item, groupName);

  if (item.link === undefined) {
    return <span className='wrap-anywhere'>{text}</span>;
  }

  return (
    <Link {...item.link} aria-label={label} className={USE_LINK}>
      <span className='wrap-anywhere'>{text}</span>
    </Link>
  );
}

function ProxyGroupUseSetting({ item }: { item: Extract<ProxyGroupUseItem, { kind: 'setting' }> }) {
  const { t } = useTranslation(PROXY_GROUPS_NS);
  const metadata = useConfigFieldMetadata('root', undefined, item.path);
  const text = toSettingText(t, item.path, metadata.label);

  return (
    <span className='inline-flex items-center gap-0.5'>
      {item.link === undefined ? (
        <span className='wrap-anywhere'>{text}</span>
      ) : (
        <Link {...item.link} aria-label={t('use.settingLink', { setting: text })} className={USE_LINK}>
          <span className='wrap-anywhere'>{text}</span>
        </Link>
      )}
      <ConfigFieldHelp {...metadata} label={text} fieldKey={item.path} compact />
    </span>
  );
}

export function ProxyGroupUsage({ groupName, use }: { groupName: string; use?: ProxyGroupUseState | undefined }) {
  const { t } = useTranslation(PROXY_GROUPS_NS);
  const [expanded, setExpanded] = useState(false);

  if (use === undefined || use.status === 'pending') return null;

  const items = use.status === 'used' ? use.items : [];
  const hiddenCount = items.length > VISIBLE_USE_LIMIT ? items.length - VISIBLE_USE_LIMIT : 0;
  const visibleItems = expanded || hiddenCount === 0 ? items : items.slice(0, VISIBLE_USE_LIMIT);

  return (
    <CardFooter className='flex-wrap items-baseline gap-x-2 gap-y-0.5 py-2.5 text-xs text-muted-foreground'>
      {use.status === 'unused' && <p>{t('use.unused')}</p>}
      {use.status === 'unknown' && <p>{t(UNKNOWN_REASON_KEY[use.reason])}</p>}
      {use.status === 'used' && (
        <>
          <span>{t('use.label')}</span>
          <ul className='flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5'>
            {visibleItems.map((item) => (
              <li key={item.key}>
                <ProxyGroupUseEntry item={item} groupName={groupName} />
              </li>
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
              className='h-auto p-0 text-xs'
            >
              {expanded ? t('use.showLess') : t('use.showMore', { count: hiddenCount })}
            </Button>
          )}
        </>
      )}
    </CardFooter>
  );
}
