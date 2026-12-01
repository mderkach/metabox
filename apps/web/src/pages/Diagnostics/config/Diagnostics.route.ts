export { parseDiagnosticsSearch, type DiagnosticsSearch } from '@entities/Diag';

export const DIAGNOSTICS_PATH = '/diagnostics';

export const loadDiagnosticsPage = async () => import('../ui/DiagnosticsPage');
