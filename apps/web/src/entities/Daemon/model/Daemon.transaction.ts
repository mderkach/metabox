import { APPLY_PHASE } from './Daemon.model';

/** Mirrors the daemon's `apply.Transaction.Active` check (`applying` or `awaiting_confirm`). */
export function isApplyActive(phase: string | undefined): boolean {
  return phase === APPLY_PHASE.Applying || phase === APPLY_PHASE.AwaitingConfirm;
}
