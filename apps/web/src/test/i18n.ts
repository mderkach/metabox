import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { TEST_RESOURCES } from 'virtual:metabox-test-locales';

import { FALLBACK_LANGUAGE, I18N_OPTIONS } from '@shared/lib/i18n';

/**
 * The test dictionary is preassembled by `metabox-i18n` into one virtual module so
 * isolated test files do not evaluate ~160 individual JSON modules on startup.
 */
export async function initTestI18n(): Promise<void> {
  if (i18next.isInitialized) {
    if (i18next.language !== FALLBACK_LANGUAGE) {
      await i18next.changeLanguage(FALLBACK_LANGUAGE);
    }
    return;
  }

  await i18next.use(initReactI18next).init({
    ...I18N_OPTIONS,
    lng: FALLBACK_LANGUAGE,
    resources: TEST_RESOURCES,
  });
}
