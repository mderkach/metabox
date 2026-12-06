import { useMutation, useQueryClient } from '@tanstack/react-query';

import { getConfigOptions } from '@entities/Config';
import {
  changeDataplane,
  previewDataplaneChange,
  useSaveDataplaneTransaction,
  type DataplaneModel,
} from '@entities/Dataplane';
import { ApiError } from '@shared/api';

import { settingsEnableIssues, type SettingsEnableIssue } from '../model/DataplaneSettings.preflight';

const NOT_FOUND = 404;

export interface SettingsCandidate {
  current: DataplaneModel;
  model: DataplaneModel;
  base: string;
}

export class SettingsConfigChangedError extends Error {}

export function useSettingsReview() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async function review(candidate: SettingsCandidate) {
      const enabling = !candidate.current.enabled && candidate.model.enabled;
      const [impact, saved] = await Promise.all([
        previewDataplaneChange(candidate).catch((error: unknown) => {
          if (error instanceof ApiError && error.status === NOT_FOUND && error.code === 'not_found') {
            return { status: 'unknown', reason: 'unavailable_preview' } as const;
          }
          throw error;
        }),
        enabling ? queryClient.query({ ...getConfigOptions(), staleTime: 0 }) : Promise.resolve(null),
      ]);
      const issues: SettingsEnableIssue[] = saved === null ? [] : settingsEnableIssues(saved.text, candidate.model);
      return { candidate, impact, issues, configEtag: saved?.etag ?? null };
    },
  });
}

export type SettingsReview = NonNullable<ReturnType<typeof useSettingsReview>['data']>;

export function useApplySettings() {
  const queryClient = useQueryClient();
  const save = useSaveDataplaneTransaction();

  return useMutation({
    mutationFn: async function apply(review: SettingsReview) {
      const { candidate } = review;
      if (!candidate.current.enabled && candidate.model.enabled) {
        const saved = await queryClient.query({ ...getConfigOptions(), staleTime: 0 });
        if (saved.etag !== review.configEtag || settingsEnableIssues(saved.text, candidate.model).length > 0) {
          throw new SettingsConfigChangedError();
        }
      }
      return changeDataplane(candidate);
    },
    onSuccess: save,
  });
}
