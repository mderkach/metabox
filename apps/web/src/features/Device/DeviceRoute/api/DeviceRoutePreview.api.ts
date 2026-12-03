import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { DATAPLANE_QUERY, previewDataplaneChange, type DataplaneChange } from '@entities/Dataplane';
import { ApiError } from '@shared/api';

const NOT_FOUND = 404;
const PRECONDITION_FAILED = 412;

type Candidate = DataplaneChange & { base: string };

async function assess(change: Candidate) {
  try {
    return await previewDataplaneChange(change);
  } catch (error) {
    if (error instanceof ApiError && error.status === NOT_FOUND && error.code === 'not_found') {
      return { status: 'unknown', reason: 'unavailable_preview' } as const;
    }
    throw error;
  }
}

export function useDeviceRoutePreview(etag: string | null, sourceChanged = false) {
  const id = useId();
  const queryClient = useQueryClient();
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const preview = useMutation({
    mutationFn: assess,
    onError: (error) => {
      if (error instanceof ApiError && error.status === PRECONDITION_FAILED) {
        void queryClient.invalidateQueries({ queryKey: DATAPLANE_QUERY.model() });
      }
    },
  });

  function start(change: DataplaneChange) {
    if (change.base === null) return;
    const next = { model: change.model, base: change.base };
    setCandidate(next);
    preview.mutate(next);
  }

  function close() {
    setCandidate(null);
    preview.reset();
  }

  function retry() {
    if (candidate?.base === etag) preview.mutate(candidate);
  }

  const stale =
    candidate !== null &&
    (sourceChanged ||
      candidate.base !== etag ||
      (preview.error instanceof ApiError && preview.error.status === PRECONDITION_FAILED));
  const impact = stale ? undefined : preview.data;
  const describedBy = impact?.status === 'removed' || impact?.status === 'unknown' ? id : undefined;

  return {
    candidate,
    start,
    close,
    retry,
    ready: preview.isSuccess && !stale,
    stale,
    failed: preview.isError && !stale,
    pending: preview.isPending && !stale,
    impact,
    describedBy,
  };
}

export type DeviceRoutePreview = ReturnType<typeof useDeviceRoutePreview>;
