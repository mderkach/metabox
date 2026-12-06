import { useTranslation } from 'react-i18next';

import { ConnectionRuleText } from '@entities/Connection';
import type { RouteExplanation as RouteExplanationModel } from '@entities/Route';

import { ROUTE_EXPLANATION_NS } from '../i18n/RouteExplanation.namespace.generated';

/**
 * Rules above the one that hit; without `numbered` their positions are not those of the file.
 */
export function RouteExplanationBefore({
  rules,
  numbered,
}: {
  rules: RouteExplanationModel['rules'];
  numbered: boolean;
}) {
  const { t } = useTranslation(ROUTE_EXPLANATION_NS);

  return (
    <section className='flex flex-col gap-1.5'>
      <h3 className='text-sm font-medium'>{t('before.title')}</h3>
      <ul aria-label={t('before.label')} className='flex flex-col gap-1'>
        {rules.map((rule) => (
          <li key={rule.index} className='flex gap-2 text-xs text-muted-foreground'>
            {numbered && <span className='w-5 shrink-0 text-right font-mono tabular-nums'>{rule.index + 1}</span>}
            <span className='min-w-0 wrap-anywhere'>
              <ConnectionRuleText rule={rule.conditions} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
