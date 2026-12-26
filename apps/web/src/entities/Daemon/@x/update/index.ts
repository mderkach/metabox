// What the Daemon slice allows the Update slice to import: a core package update
// goes through the daemon apply cycle, and its transaction lies in the daemon status.
export { getDaemonStatusOptions } from '../../api';
export { ApplyTransactionSchema } from '../../api/Daemon.schema';
export type { ApplyTransactionWire } from '../../api/Daemon.schema';
export { isApplyActive, toApplyTransaction } from '../../model';
export type { ApplyTransaction } from '../../model';
