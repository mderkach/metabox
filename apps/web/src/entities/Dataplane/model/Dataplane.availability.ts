import { API_FAILURE, ApiError } from '@shared/api';

const NOT_FOUND = 404;
const NOT_IMPLEMENTED = 501;

export function isDataplaneUnavailable(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.kind === API_FAILURE.Response &&
    ((error.status === NOT_FOUND && (error.code === null || error.code === 'not_found')) ||
      (error.status === NOT_IMPLEMENTED && error.code === 'dataplane_unavailable'))
  );
}
