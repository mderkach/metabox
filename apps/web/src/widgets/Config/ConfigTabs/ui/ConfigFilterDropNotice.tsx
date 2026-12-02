import { Link } from '@tanstack/react-router';
import { Info, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { SimpleFilterDropReason } from '@entities/Rule';
import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';
import { Alert, AlertDescription, AlertTitle, Button, buttonVariants } from '@shared/ui';

import { CONFIG_TABS_NS } from '../i18n/ConfigTabs.namespace.generated';

/** Notice shown in Simple when switching from an Editor filter Simple cannot represent. */
export function ConfigFilterDropNotice({
  reasons,
  returnLink,
  onDismiss,
}: {
  reasons: readonly SimpleFilterDropReason[];
  returnLink: PageLink;
  onDismiss: () => void;
}) {
  const { t, i18n } = useTranslation(CONFIG_TABS_NS);
  const labels = reasons.map((reason) => t(`filterDrop.reasons.${reason}`));
  const formattedReasons = new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' }).format(labels);

  return (
    <div className='shrink-0 px-4 pt-4 sm:px-6'>
      <Alert role='status'>
        <Info aria-hidden='true' />
        <AlertTitle>{t('filterDrop.title')}</AlertTitle>
        <AlertDescription>{t('filterDrop.description', { reasons: formattedReasons })}</AlertDescription>
        <div className='col-start-2 mt-1.5 flex flex-wrap items-center gap-2'>
          <Link
            {...returnLink}
            className={cn(
              buttonVariants({ variant: 'outline', size: 'sm' }),
              'max-md:min-h-11 pointer-coarse:min-h-11'
            )}
          >
            {t('filterDrop.return')}
          </Link>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='text-muted-foreground max-md:min-h-11 pointer-coarse:min-h-11'
            onClick={onDismiss}
          >
            <X aria-hidden='true' />
            {t('filterDrop.dismiss')}
          </Button>
        </div>
      </Alert>
    </div>
  );
}
