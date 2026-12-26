import i18next from 'i18next';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { API_FAILURE, ApiError } from '../ApiError';
import { failureText } from '../failureText';
import { showQueryError } from '../queryMeta';

function failure(code: string, message: string): ApiError {
  return new ApiError(API_FAILURE.Response, message, { status: 502, code });
}

afterEach(async () => {
  vi.restoreAllMocks();
  await i18next.changeLanguage('ru');
});

describe('failureText', () => {
  it.each([
    ['ru', 'ядро не отвечает'],
    ['en', 'the core does not respond'],
  ])('translates a failure by code instead of taking the daemon message (%s)', async (language, text) => {
    await i18next.changeLanguage(language);

    expect(failureText(failure('runtime_unavailable', 'sing-box runtime unavailable'))).toBe(text);
  });

  it('stays silent about an unknown code: the panel has no translation for it', () => {
    expect(failureText(failure('quantum_flux', 'something new'))).toBeNull();
  });

  it('stays silent about an error not from the daemon', () => {
    expect(failureText(new Error('оборвалась сеть'))).toBeNull();
  });

  it.each([
    ['en', 'shared cache tag "cf" conflicts between remote rule set and WARP endpoint'],
    ['ru', 'тег общего кэша «cf» используется дважды: удалённый сет правил и конечная точка WARP'],
  ])('formats cache_tag_conflict details in the active language (%s)', async (language, expected) => {
    await i18next.changeLanguage(language);

    const err = new ApiError(API_FAILURE.Response, 'fallback', {
      status: 422,
      code: 'cache_tag_conflict',
      details: { tag: 'cf', first: 'rule_set', second: 'warp_endpoint' },
    });

    expect(failureText(err)).toBe(expected);
  });

  it('falls back to generic cache_tag_conflict text when details are omitted', async () => {
    await i18next.changeLanguage('en');

    const err = new ApiError(API_FAILURE.Response, 'fallback', {
      status: 422,
      code: 'cache_tag_conflict',
    });

    expect(failureText(err)).toBe('two shared cache entries resolve to the same tag');
  });

  it.each([
    ['en', 'not enough /tmp space: 72.0\u00a0MB needed, 50.0\u00a0MB available'],
    ['ru', 'недостаточно места в /tmp: нужно 72.0\u00a0МБ, доступно 50.0\u00a0МБ'],
  ])('formats insufficient_space details with needed and available byte counts (%s)', async (language, expected) => {
    await i18next.changeLanguage(language);

    const err = new ApiError(API_FAILURE.Response, 'fallback', {
      status: 507,
      code: 'insufficient_space',
      details: { resource: 'tmp', needed_bytes: 72 * 1024 * 1024, available_bytes: 50 * 1024 * 1024 },
    });

    expect(failureText(err)).toBe(expected);
  });

  it.each([
    ['en', 'update the core to at least 1.14.10.2.7.6 first (installed: 1.14.3-extended-2.7.3)'],
    ['ru', 'сначала обновите ядро минимум до 1.14.10.2.7.6 (установлено: 1.14.3-extended-2.7.3)'],
  ])('formats core_dependency_unsatisfied details (%s)', async (language, expected) => {
    await i18next.changeLanguage(language);

    const err = new ApiError(API_FAILURE.Response, 'fallback', {
      status: 409,
      code: 'core_dependency_unsatisfied',
      details: { required_version: '1.14.10.2.7.6', installed_version: '1.14.3-extended-2.7.3' },
    });

    expect(failureText(err)).toBe(expected);
  });
});

describe('showQueryError', () => {
  it('shows what failed and why', () => {
    const errorSpy = vi.spyOn(toast, 'error').mockImplementation(() => '');
    showQueryError(
      { showError: true, errorMessageKey: 'toast.proxy.delay.failed' },
      failure('runtime_unavailable', 'sing-box runtime unavailable')
    );

    expect(errorSpy).toHaveBeenCalledWith('Проверить задержку не удалось: ядро не отвечает');
  });

  it('an unknown code leaves the daemon message as fallback text', () => {
    const errorSpy = vi.spyOn(toast, 'error').mockImplementation(() => '');
    showQueryError({ showError: true }, failure('quantum_flux', 'something new'));

    expect(errorSpy).toHaveBeenCalledWith('something new');
  });
});
