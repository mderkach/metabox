import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '../i18n';
import type { LiveMessage } from '../lib/useLiveRegion';

/**
 * Persistent screen-reader live region (mounted empty in advance so updates are announced).
 * Keying the inner span by `message.id` ensures repeated identical text is re-announced.
 */
export function LiveRegion({ message }: { message: LiveMessage | null }) {
  const { t } = useTranslation(SHARED_NS);

  return (
    <div role='status' aria-live='polite' aria-atomic='true' aria-label={t('liveRegion.label')} className='sr-only'>
      {message !== null && <span key={message.id}>{message.text}</span>}
    </div>
  );
}
