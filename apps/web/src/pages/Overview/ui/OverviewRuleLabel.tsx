import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewLinks } from '../model/Overview.links';
import type { OverviewRulePreview } from '../model/Overview.outbounds';

export function OverviewRuleLabel({
  rule,
  ruleSetLink,
}: {
  rule: OverviewRulePreview;
  ruleSetLink: OverviewLinks['ruleSet'];
}) {
  const { t } = useTranslation(OVERVIEW_NS);
  const caption = rule.mode ? t('outbounds.modeRule', { mode: rule.caption }) : rule.caption;

  return (
    <span className='inline-flex max-w-full flex-wrap items-baseline gap-x-1.5'>
      {!rule.ruleSets.includes(caption) && caption}
      {rule.ruleSets.map((tag) => (
        <Link
          key={tag}
          {...ruleSetLink(tag)}
          aria-label={t('links.ruleSet', { name: tag })}
          className='inline-flex min-w-0 items-center rounded-sm font-mono wrap-anywhere underline-offset-2 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11 pointer-coarse:min-w-11'
        >
          {tag}
        </Link>
      ))}
    </span>
  );
}
