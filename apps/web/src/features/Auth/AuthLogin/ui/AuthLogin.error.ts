import type { ParseKeys, TFunction } from 'i18next';

import { ApiError, failureText, type ApiFailureCode } from '@shared/api';

import type { AUTH_LOGIN_NS } from '../i18n/AuthLogin.namespace.generated';
import { lockoutMinutes } from '../model';

type LoginKey = ParseKeys<typeof AUTH_LOGIN_NS>;

const LOGIN_LOCKED: ApiFailureCode = 'login_locked';

/** Refusals the login form explains in its own words; the rest go through the shared failure table. */
const REFUSAL_KEY: Readonly<Record<string, LoginKey | undefined>> = {
  password_wrong: 'error.wrong',
} satisfies Partial<Record<ApiFailureCode, LoginKey>>;

function lockedText(error: ApiError, t: TFunction<typeof AUTH_LOGIN_NS>): string {
  const minutes = lockoutMinutes(error.retryAfter);

  return minutes === null ? t('error.lockedUnknown') : t('error.locked', { count: minutes });
}

export function loginRefusalText(error: unknown, t: TFunction<typeof AUTH_LOGIN_NS>): string {
  if (error instanceof ApiError && error.code === LOGIN_LOCKED) {
    return lockedText(error, t);
  }

  if (error instanceof ApiError && error.code !== null) {
    const key = REFUSAL_KEY[error.code];

    if (key !== undefined) {
      return t(key);
    }
  }

  return failureText(error) ?? (error instanceof Error ? error.message : t('error.unknown'));
}
