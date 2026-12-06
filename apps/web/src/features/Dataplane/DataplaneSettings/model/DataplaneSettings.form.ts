import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { useDataplaneNetworks, type Dataplane } from '@entities/Dataplane';
import { ApiError } from '@shared/api';

import {
  useApplySettings,
  useSettingsReview,
  type SettingsCandidate,
  type SettingsReview,
} from '../api/DataplaneSettings.api';
import {
  DataplaneSettingsSchema,
  sameNetworks,
  settingsCandidate,
  settingsChanged,
  settingsValues,
} from './DataplaneSettings.model';

const PRECONDITION_FAILED = 412;

export function useSettingsForm(data: Dataplane, locked: boolean, refresh: () => void, onApplied: () => void) {
  const [initial] = useState(() => settingsValues(data.model));
  const form = useForm({ defaultValues: initial, resolver: zodResolver(DataplaneSettingsSchema) });
  const values = useWatch({ control: form.control });
  const next = settingsCandidate(data.model, initial, {
    enabled: values.enabled ?? initial.enabled,
    dnsHijack: values.dnsHijack ?? initial.dnsHijack,
    lanInterface: values.lanInterface ?? initial.lanInterface,
  });
  const inventory = useDataplaneNetworks();
  const networksBlocked =
    (inventory.isError || inventory.isPending) && !sameNetworks(data.model.lanInterface, next.lanInterface);
  const review = useSettingsReview();
  const apply = useApplySettings();
  const [candidate, setCandidate] = useState<SettingsCandidate | null>(null);
  const reviewConflict = review.error instanceof ApiError && review.error.status === PRECONDITION_FAILED;
  const stale = candidate !== null && (candidate.base !== data.etag || reviewConflict);
  const dirty = settingsChanged(data.model, next);

  useEffect(
    function refreshRejectedReview() {
      if (reviewConflict) refresh();
    },
    [reviewConflict, refresh]
  );

  function closeReview() {
    setCandidate(null);
    review.reset();
  }

  function startReview() {
    if (locked || networksBlocked || !dirty || data.etag === null) return;
    apply.reset();
    const pending = { current: data.model, model: next, base: data.etag };
    setCandidate(pending);
    review.mutate(pending);
  }

  function applyReviewed(checked: SettingsReview) {
    if (locked || networksBlocked || stale || checked.candidate !== candidate || checked.issues.length > 0) return;
    apply.mutate(checked, {
      onSuccess: onApplied,
      onError: () => {
        closeReview();
        refresh();
      },
    });
  }

  return {
    form,
    dirty,
    networksBlocked,
    candidate,
    review,
    apply,
    stale,
    startReview,
    closeReview,
    applyReviewed,
  };
}
