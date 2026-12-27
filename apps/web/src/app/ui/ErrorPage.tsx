import type { ErrorComponentProps } from '@tanstack/react-router';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { failureText } from '@shared/api';
import { SHARED_NS } from '@shared/i18n';
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@shared/ui';

import { APP_NS } from '../i18n';

/**
 * Fallback boundary inside the shell for unhandled panel errors (keeping the sidebar usable).
 * Reassures the user that the router is unaffected and tucks raw exception details under a disclosure.
 */
export function ErrorPage({ error }: ErrorComponentProps) {
  const { t } = useTranslation(APP_NS);
  const reason = failureText(error);

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant='icon'>
          <TriangleAlert />
        </EmptyMedia>
        <EmptyTitle>
          <h1>{t('error.unknown', { ns: SHARED_NS })}</h1>
        </EmptyTitle>
        <EmptyDescription>{reason ?? t('error.description')}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          variant='outline'
          size='sm'
          onClick={() => {
            globalThis.location.reload();
          }}
        >
          {t('error.reload')}
        </Button>
        {error instanceof Error && (
          <details className='w-full text-left text-xs text-muted-foreground'>
            <summary className='cursor-pointer'>{t('error.details')}</summary>
            <pre className='mt-2 overflow-x-auto font-mono whitespace-pre-wrap'>{error.message}</pre>
          </details>
        )}
      </EmptyContent>
    </Empty>
  );
}
