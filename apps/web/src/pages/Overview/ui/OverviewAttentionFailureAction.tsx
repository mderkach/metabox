import { useTranslation } from 'react-i18next';

import { useSelectProxy } from '@features/Proxy/ProxySelect';
import { Button } from '@shared/ui';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OVERVIEW_ATTENTION, OverviewAttentionItem } from '../model/Overview.attention';
import { OverviewAttentionFailureCheck } from './OverviewAttentionFailureCheck';

export function OverviewAttentionFailureAction({
  item,
  descriptionId,
  probesPending,
  onTest,
}: {
  item: Extract<OverviewAttentionItem, { kind: typeof OVERVIEW_ATTENTION.Failed }>;
  descriptionId: string;
  probesPending: boolean;
  onTest: (tags: readonly string[]) => Promise<void>;
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const select = useSelectProxy();

  if (!item.blocked || item.group === undefined)
    return <OverviewAttentionFailureCheck checks={item.checks} descriptionId={descriptionId} />;

  const switchGroup = item.selector !== undefined && item.replacement !== undefined;
  return (
    <Button
      type='button'
      variant='outline'
      size='sm'
      disabled={switchGroup ? select.isPending : probesPending}
      focusableWhenDisabled
      aria-describedby={descriptionId}
      className='h-auto min-h-7 max-w-full wrap-anywhere whitespace-normal max-sm:w-full pointer-coarse:min-h-11'
      onClick={() => {
        if (item.selector !== undefined && item.replacement !== undefined) {
          select.mutate({ group: item.selector, node: item.replacement });
        } else {
          void onTest(item.checks.map((check) => check.name));
        }
      }}
    >
      {switchGroup
        ? t('attention.switch', { group: item.selector, outbound: item.replacement })
        : t('attention.recheck', { group: item.group.name })}
    </Button>
  );
}
