import { Eye, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';

/** Persistent two-column disclosure contrasting redacted fields against retained identifiers. */
export function DiagnosticsPrivacyDisclosure() {
  const { t } = useTranslation(DIAGNOSTICS_NS);

  return (
    <div className='grid grid-cols-1 gap-3 border-b border-border bg-muted/30 px-4 py-3 text-xs md:grid-cols-2'>
      <div className='flex min-w-0 flex-col gap-1.5'>
        <div className='flex items-center gap-1.5 font-medium text-foreground'>
          <ShieldCheck className='size-3.5 shrink-0 text-signal-ok' aria-hidden='true' />
          <span>{t('bundle.privacy.maskedHeading')}</span>
        </div>
        <ul className='list-disc space-y-1 pl-4 text-pretty text-muted-foreground'>
          <li>{t('bundle.privacy.maskedItems.secrets')}</li>
          <li>{t('bundle.privacy.maskedItems.urls')}</li>
          <li>{t('bundle.privacy.maskedItems.comments')}</li>
          <li>{t('bundle.privacy.maskedItems.credentials')}</li>
        </ul>
      </div>

      <div className='flex min-w-0 flex-col gap-1.5'>
        <div className='flex items-center gap-1.5 font-medium text-foreground'>
          <Eye className='size-3.5 shrink-0 text-signal-warn' aria-hidden='true' />
          <span>{t('bundle.privacy.retainedHeading')}</span>
        </div>
        <ul className='list-disc space-y-1 pl-4 text-pretty text-muted-foreground'>
          <li>{t('bundle.privacy.retainedItems.hosts')}</li>
          <li>{t('bundle.privacy.retainedItems.urls')}</li>
          <li>{t('bundle.privacy.retainedItems.lan')}</li>
          <li>{t('bundle.privacy.retainedItems.rules')}</li>
          <li>{t('bundle.privacy.retainedItems.logs')}</li>
        </ul>
      </div>
    </div>
  );
}
