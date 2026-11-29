import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { Button, CARD_FLUSH, CARD_TITLE, Card } from '@shared/ui';
import { DAEMON_SERVICE_NS, DaemonServiceControl } from '@widgets/Daemon/DaemonService';

import { OVERVIEW_NS } from '../i18n/Overview.namespace.generated';
import type { OverviewRecovery } from '../lib/Overview.recovery';

function OverviewStatusProto({ recovery }: { recovery?: OverviewRecovery }) {
  const { t } = useTranslation(OVERVIEW_NS);

  const canRestore = recovery?.version?.canRestore === true;

  return (
    <section aria-label={t('status.label')}>
      <Card className={cn(CARD_FLUSH, 'px-4 py-3')}>
        {recovery ? (
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <h2 className={CARD_TITLE}>{t('title', { ns: DAEMON_SERVICE_NS })}</h2>
            <Button
              type='button'
              size='sm'
              variant={canRestore ? 'outline' : 'default'}
              className='aria-disabled:opacity-50'
              aria-busy={recovery.busy}
              disabled={recovery.busy}
              focusableWhenDisabled
              onClick={(event) => {
                recovery.start(event.currentTarget);
              }}
            >
              {canRestore ? t('stopped.startCurrent') : t('action.start', { ns: DAEMON_SERVICE_NS })}
            </Button>
          </div>
        ) : (
          <DaemonServiceControl compact heading='h2' showRestart={false} showStatus={false} />
        )}
      </Card>
    </section>
  );
}

export const OverviewStatus = memo(OverviewStatusProto);
