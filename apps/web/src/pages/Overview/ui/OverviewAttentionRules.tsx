import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { formatList } from '@shared/lib/format';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewRulePreview } from '../model/Overview.outbounds';

const PREVIEW_RULES = 2;

export function OverviewAttentionRules({
  rules,
  blocked = false,
}: {
  rules: readonly OverviewRulePreview[];
  blocked?: boolean;
}) {
  const { t, i18n } = useTranslation(OVERVIEW_NS);
  if (rules.length === 0) return null;

  const captions = rules
    .slice(0, PREVIEW_RULES)
    .map((rule) => (rule.mode ? t('outbounds.modeRule', { mode: rule.caption }) : rule.caption));
  const hidden = rules.length - captions.length;
  const names =
    hidden > 0
      ? `${captions.join(', ')} ${t('list.andMore', { ns: SHARED_NS, count: hidden })}`
      : formatList(captions, i18n.resolvedLanguage);

  return (
    <p className='text-xs text-muted-foreground'>
      {t(blocked ? 'attention.rulesBlocked' : 'attention.rules', { count: rules.length, names })}
    </p>
  );
}
