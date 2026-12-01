import { useTranslation } from 'react-i18next';

import type { ProxyGroup, ProxyNode } from '@entities/Proxy';
import { useTestProxyDelays } from '@features/Proxy/ProxyDelay';
import { SHARED_NS } from '@shared/i18n';
import { Button } from '@shared/ui';

import { PROXIES_NS } from '../i18n/Proxies.namespace.generated';

/**
 * Measurement of every node on the screen: the members of all groups and, without
 * groups, the config outbounds. A group probe would measure only its current node.
 *
 * Placed in the group/server list header so actions that operate on list items
 * sit with that list rather than in the page header.
 */
export function ProxyTestAll({
  groups,
  nodes,
  onTested,
  onTestStart,
}: {
  groups: ProxyGroup[];
  nodes: ProxyNode[];
  /** The measurement passed in all groups: a failure in at least one shows an error toast. */
  onTested: () => void;
  onTestStart?: (() => void) | undefined;
}) {
  const { t } = useTranslation(PROXIES_NS);
  const delay = useTestProxyDelays();
  const names = [...groups.flatMap((group) => group.nodes), ...nodes].map((node) => node.name);

  return (
    <Button
      variant='outline'
      size='sm'
      disabled={names.length === 0 || delay.isPending}
      onClick={() => {
        onTestStart?.();
        void delay.test(names).then(function announceTested(success) {
          if (success) onTested();
        });
      }}
    >
      {delay.isPending ? t('delay.testing', { ns: SHARED_NS }) : t('testAll.action')}
    </Button>
  );
}
