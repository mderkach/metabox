import { useTranslation } from 'react-i18next';

import { DELAY_TIMEOUT, toDelayLabel, type ProxyNode } from '@entities/Proxy';
import { DELAY_TONE } from '@entities/Proxy';
import { cn } from '@shared/lib/utils';

import { PROXY_GROUPS_NS } from '../i18n/ProxyGroups.namespace.generated';

export function ProxyNodeDelayValue({ node }: { node: ProxyNode }) {
  const { t } = useTranslation(PROXY_GROUPS_NS);
  const text = toDelayLabel(t, node);

  if (node.delay === null) {
    return <span className='shrink-0 text-xs whitespace-nowrap text-muted-foreground'>{text}</span>;
  }

  // A separate label, not "65535 ms": this is a connection failure, not a latency.
  if (node.delay >= DELAY_TIMEOUT) {
    return <span className='shrink-0 text-xs font-medium whitespace-nowrap text-signal-bad'>{text}</span>;
  }

  return (
    <span
      className={cn(
        'shrink-0 font-mono text-xs font-medium whitespace-nowrap tabular-nums',
        DELAY_TONE[node.delayState]
      )}
    >
      <data value={node.delay}>{text}</data>
    </span>
  );
}
