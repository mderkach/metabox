import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

import {
  ConfigDnsAlignmentBanner,
  findingRawSearch,
  type DnsAlignmentRawSearch,
} from '@features/Config/ConfigDnsAlignment';
import { ConfigDnsEdit } from '@features/Config/ConfigDnsEdit';
import type { PageLink } from '@shared/lib/navigation';
import { Card } from '@shared/ui';

import { SIMPLE_ROUTES_NS } from '../i18n/SimpleRoutes.namespace.generated';
import { SimpleRoutesSection } from './SimpleRoutesSection';

export function SimpleRoutesDns({
  ref,
  text,
  servers,
  rules,
  final,
  rawLink,
  children,
}: {
  ref?: Ref<HTMLElement> | undefined;
  text: string;
  servers: number;
  rules: number;
  final?: string;
  rawLink?: (search: DnsAlignmentRawSearch) => PageLink;
  children?: ReactNode;
}) {
  const { t } = useTranslation(SIMPLE_ROUTES_NS);
  const [opened, setOpened] = useState(false);

  return (
    <SimpleRoutesSection ref={ref} section='dns'>
      {children}
      <ConfigDnsAlignmentBanner
        text={text}
        rawFindingLink={rawLink === undefined ? undefined : (finding) => rawLink(findingRawSearch(finding))}
      />
      <Card size='sm' className='py-0'>
        <details
          className='group'
          data-slot='route-help'
          onToggle={(event) => {
            if (event.currentTarget.open) setOpened(true);
          }}
        >
          <summary className='flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-3 font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden'>
            {t('dns.settings')}
            <ChevronDown
              aria-hidden
              className='size-4 shrink-0 text-muted-foreground transition-transform duration-(--motion-exit) group-open:rotate-180 motion-reduce:transition-none'
            />
          </summary>
          <div className='grid min-w-0 gap-4 px-3 pb-3 text-sm'>
            <div className='flex flex-wrap gap-x-4 gap-y-1 text-xs wrap-anywhere text-muted-foreground'>
              <span>
                {final !== undefined && final !== '' ? t('dns.final', { tag: final }) : t('dns.finalUnknown')}
              </span>
              <span>{t('dns.servers', { count: servers })}</span>
              <span>{t('dns.rules', { count: rules })}</span>
            </div>
            {opened && <ConfigDnsEdit text={text} />}
          </div>
        </details>
      </Card>
    </SimpleRoutesSection>
  );
}
