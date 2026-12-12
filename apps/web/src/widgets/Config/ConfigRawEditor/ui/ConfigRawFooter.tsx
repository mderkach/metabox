import { CircleAlert, CircleCheck } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';

import type { ConfigIssue } from '@entities/Config';
import { SHARED_NS } from '@shared/i18n';
import { Badge, Button } from '@shared/ui';

import { CONFIG_RAW_EDITOR_NS } from '../i18n/ConfigRawEditor.namespace.generated';

/** Remarks beyond this number are named by a counter: the footer is not a journal. */
const VISIBLE_ISSUES = 3;

export function ConfigRawFooter({
  lines,
  error,
  placeholderLine,
  issues,
  onJumpIssue,
}: {
  lines: number;
  error: string | null;
  placeholderLine: number | null;
  issues: ConfigIssue[];
  onJumpIssue: (offset: number) => void;
}) {
  const { t } = useTranslation(CONFIG_RAW_EDITOR_NS);

  const alertText =
    error ??
    (placeholderLine === null ? null : t('jsonMask.placeholderError', { ns: SHARED_NS, line: placeholderLine }));

  return (
    <footer className='flex shrink-0 flex-wrap items-center gap-2.5 text-xs'>
      <Badge variant='outline'>{t('lines', { count: lines })}</Badge>

      {alertText === null ? (
        <p className='flex items-center gap-1.5 text-signal-ok'>
          <CircleCheck className='size-3.5' aria-hidden='true' />
          {t('parsed')}
        </p>
      ) : (
        <p role='alert' className='flex items-center gap-1.5 text-destructive'>
          <CircleAlert className='size-3.5' aria-hidden='true' />
          {alertText}
        </p>
      )}

      {issues.length > 0 && (
        <div className='w-full text-muted-foreground'>
          <p>
            <Trans
              t={t}
              i18nKey='issues'
              values={{ count: issues.length }}
              components={{ code: <code className='font-mono' /> }}
            />
          </p>
          <ul className='mt-1 flex flex-col items-start gap-0.5'>
            {issues.slice(0, VISIBLE_ISSUES).map((issue) => (
              <li key={issue.text} className='font-mono text-xs'>
                {issue.offset === null ? (
                  issue.text
                ) : (
                  <Button
                    variant='link'
                    className='h-auto p-0 font-mono text-xs whitespace-normal text-muted-foreground underline decoration-dotted'
                    onClick={() => {
                      onJumpIssue(issue.offset ?? 0);
                    }}
                  >
                    {issue.text}
                  </Button>
                )}
              </li>
            ))}
            {issues.length > VISIBLE_ISSUES && (
              <li className='text-xs'>{t('issuesMore', { count: issues.length - VISIBLE_ISSUES })}</li>
            )}
          </ul>
        </div>
      )}
    </footer>
  );
}
