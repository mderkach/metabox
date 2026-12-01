import { useTranslation } from 'react-i18next';

import { PROXY_GROUPS_NS } from '../i18n/ProxyGroups.namespace.generated';
import { toGroupLabel } from './ProxyGroupLabel';

function toBehaviorKey(behaviorType: string) {
  switch (behaviorType) {
    case 'Selector':
      return 'behavior.Selector';
    case 'URLTest':
      return 'behavior.URLTest';
    case 'Fallback':
      return 'behavior.Fallback';
    case 'LoadBalance':
      return 'behavior.LoadBalance';
    default:
      return undefined;
  }
}

export function ProxyGroupBehavior({
  behaviorType,
  runtimeType,
  differsFromRuntime,
  interval,
  tolerance,
}: {
  behaviorType: string;
  runtimeType: string;
  differsFromRuntime: boolean;
  interval?: string | undefined;
  tolerance?: number | undefined;
}) {
  const { t } = useTranslation(PROXY_GROUPS_NS);
  const behaviorKey = toBehaviorKey(behaviorType);

  return (
    <p className='col-span-full w-full basis-full text-xs text-pretty text-muted-foreground'>
      <span>{behaviorKey === undefined ? t('behavior.unknown') : t(behaviorKey)}</span>
      {interval !== undefined && <span>{` · ${t('behavior.interval', { interval })}`}</span>}
      {tolerance !== undefined && <span>{` · ${t('behavior.tolerance', { tolerance })}`}</span>}
      {differsFromRuntime && (
        <span className='ms-1.5 text-signal-warn'>
          {t('behavior.mismatch', { runtimeType: toGroupLabel(t, runtimeType) })}
        </span>
      )}
    </p>
  );
}
