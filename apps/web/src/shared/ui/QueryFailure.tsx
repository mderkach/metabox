import { CircleAlert, RotateCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { failureText, type MessageKey } from '../api';
import { SHARED_NS } from '../i18n';
import { cn } from '../lib/utils';
import { Button } from './Button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from './shadcn/empty';

/**
 * Explicit data-source failure block with retry, distinct from an empty state.
 * Translates known daemon error codes and falls back to the raw error message.
 */
export function QueryFailure({
  messageKey,
  query,
}: {
  /** What was not read: the same key as the toast in the request's `meta`. */
  messageKey: MessageKey;
  query: { error: Error | null; isFetching: boolean; refetch: () => unknown };
}) {
  const { t } = useTranslation(SHARED_NS);

  return (
    <Empty className='border'>
      <EmptyHeader>
        <EmptyMedia variant='icon'>
          <CircleAlert />
        </EmptyMedia>
        <EmptyTitle>{t(messageKey)}</EmptyTitle>
        {query.error !== null && <EmptyDescription>{failureText(query.error) ?? query.error.message}</EmptyDescription>}
      </EmptyHeader>
      <EmptyContent>
        <Button
          variant='outline'
          size='sm'
          disabled={query.isFetching}
          onClick={() => {
            void query.refetch();
          }}
        >
          <RotateCw data-icon='inline-start' className={cn(query.isFetching && 'animate-spin')} />
          {query.isFetching ? t('source.retrying') : t('source.retry')}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
