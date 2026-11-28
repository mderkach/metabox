import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { CARD_FLUSH, Card } from '@shared/ui';
import { DaemonServiceControl } from '@widgets/Daemon/DaemonService';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
function OverviewStatusProto() {
  const { t } = useTranslation(OVERVIEW_NS);

  return (
    <section aria-label={t('status.label')}>
      <Card className={cn(CARD_FLUSH, 'px-4 py-3')}>
        <DaemonServiceControl compact heading='h2' showRestart={false} showStatus={false} />
      </Card>
    </section>
  );
}

export const OverviewStatus = memo(OverviewStatusProto);
