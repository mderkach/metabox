import { APPLY_PHASE, SERVICE_STATUS, type ApplyTransaction, type ServiceStatus } from '@entities/Daemon';

type InterceptionState = 'installed' | 'removed' | 'unknown';

/** Both observations must describe this stop. A configured DNS port or a completed Stop does not observe DNS forwarding. */
export interface StoppedInterceptionObservation {
  traffic: InterceptionState;
  dns: InterceptionState;
  fresh: boolean;
  explicitStop: boolean;
}

export function toStoppedNetworkEffect(
  status: ServiceStatus | null,
  observation?: StoppedInterceptionObservation
): 'stopped.retained' | 'stopped.removed' | null {
  if (observation?.fresh === true) {
    const { traffic, dns, explicitStop } = observation;
    if (status === SERVICE_STATUS.Failed && !explicitStop && traffic === 'installed' && dns === 'installed') {
      return 'stopped.retained';
    }
    if (status === SERVICE_STATUS.Stopped && explicitStop && traffic === 'removed' && dns === 'removed') {
      return 'stopped.removed';
    }
  }

  return null;
}

function rollbackFailed(transaction: ApplyTransaction | undefined): transaction is ApplyTransaction {
  return transaction?.phase === APPLY_PHASE.Failed && transaction.reasonCode === 'rollback_failed';
}

export function toStoppedCause(
  status: ServiceStatus | null,
  error?: string,
  config?: ApplyTransaction,
  dataplane?: ApplyTransaction
) {
  if (status === SERVICE_STATUS.Failed || status === SERVICE_STATUS.Stopped) {
    if (rollbackFailed(config)) return { label: 'stopped.rollbackFailed', error: config.reason } as const;
    if (rollbackFailed(dataplane))
      return { label: 'stopped.dataplaneRollbackFailed', error: dataplane.reason } as const;
  }

  if (status === SERVICE_STATUS.Failed) return { label: 'stopped.failed', error } as const;

  return { label: 'stopped.resume' } as const;
}
