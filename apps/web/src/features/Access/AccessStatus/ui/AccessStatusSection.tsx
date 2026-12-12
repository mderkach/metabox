import { useTranslation } from 'react-i18next';

import { isAccessNotFoundError, usePanelAccess } from '@entities/Access';
import { CARD_TITLE, Card, CardContent, CardHeader, QueryFailure, SkeletonRows } from '@shared/ui';

import { ACCESS_STATUS_NS } from '../i18n/AccessStatus.namespace.generated';
import { AccessStatusBody } from './AccessStatusBody';

const SKELETON_ROWS = 4;

/**
 * Read-only panel listener, request-restriction, and HTTPS status card in Settings → Access.
 * Hides cleanly when an older daemon answers 404 not_found.
 */
export function AccessStatusSection() {
  const { t } = useTranslation(ACCESS_STATUS_NS);
  const access = usePanelAccess();

  if (access.isError && isAccessNotFoundError(access.error)) {
    return null;
  }

  return (
    <Card role='region' aria-label={t('title')}>
      <CardHeader className='flex flex-col gap-1'>
        <h3 className={CARD_TITLE}>{t('title')}</h3>
        <p className='max-w-prose text-sm text-pretty text-muted-foreground'>{t('description')}</p>
      </CardHeader>
      <CardContent className='max-w-xl'>
        {access.isPending && <SkeletonRows rows={SKELETON_ROWS} className='p-0' />}
        {access.isLoadingError && <QueryFailure messageKey='source.access' query={access} />}
        {access.data !== undefined && (
          <AccessStatusBody
            access={access.data}
            isFetching={access.isFetching}
            onRetry={() => {
              void access.refetch();
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}
