import { useTranslation } from 'react-i18next';

import { formatAge } from '@shared/lib/format';

import { RULE_TABLE_NS } from '../i18n/RuleTable.namespace.generated';
import { RULE_HITS_STATE, type RuleHitsColumn } from '../model';

const HITS_NOTE = {
  [RULE_HITS_STATE.Failed]: 'hits.failed',
  [RULE_HITS_STATE.Mismatch]: 'hits.mismatch',
} as const;

export function RuleTableHitsNote({ hits }: { hits: RuleHitsColumn | null }) {
  const { t } = useTranslation(RULE_TABLE_NS);

  if (hits === null || hits.state === RULE_HITS_STATE.Pending) {
    return null;
  }

  if (hits.state === RULE_HITS_STATE.Counted) {
    return (
      <p className='text-pretty'>
        {hits.seconds > 0 ? t('hits.counted', { age: formatAge(hits.seconds) }) : t('hits.countedStart')}
      </p>
    );
  }

  return <p className='text-pretty'>{t(HITS_NOTE[hits.state])}</p>;
}
