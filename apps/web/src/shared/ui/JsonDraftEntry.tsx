import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '../i18n';
import { useRawEditorIndent } from '../lib/rawIndent';
import { Button } from './Button';
import { JsonIndentSelect } from './JsonIndentSelect';
import { JsonTextarea, type JsonTextareaHandle } from './JsonTextarea';
import { resolveIndentUnit } from './JsonTextarea.lib';
import { Alert, AlertDescription, AlertTitle } from './shadcn/alert';

export function JsonDraftEntry({
  editorId,
  label,
  editor: { text, syntax, conflict, warning, changeText, keepDraft, replaceWithJson },
  warningTitle,
  onReplace,
}: {
  editorId: string;
  label: string;
  editor: {
    text: string;
    syntax: { line: number; reason: string } | null;
    conflict: boolean;
    warning: string;
    changeText: (value: string) => void;
    keepDraft: () => void;
    replaceWithJson: () => void;
  };
  warningTitle?: string;
  onReplace?: () => void;
}) {
  const { t } = useTranslation(SHARED_NS);
  const { mode: indentMode, setMode: setIndentMode } = useRawEditorIndent();
  const activeIndentUnit = resolveIndentUnit(text, indentMode);
  const input = useRef<JsonTextareaHandle>(null);
  const notice = useRef<HTMLDivElement>(null);
  const errorId = `${editorId}-error`;
  const conflictId = `${editorId}-conflict`;
  const warningId = `${editorId}-warning`;
  const describedBy = [
    syntax !== null ? errorId : '',
    conflict ? conflictId : '',
    warning !== '' && warningTitle !== undefined ? warningId : '',
  ]
    .filter(Boolean)
    .join(' ');

  useLayoutEffect(
    function revealConflict() {
      if (conflict && typeof notice.current?.scrollIntoView === 'function') {
        notice.current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    },
    [conflict]
  );

  function onKeepDraft() {
    keepDraft();
    input.current?.select(0, 0);
  }

  function onUseJson() {
    replaceWithJson();
    onReplace?.();
    input.current?.select(0, 0);
  }

  return (
    <section className='flex flex-col gap-2'>
      <div className='flex flex-wrap items-center justify-end gap-2'>
        <JsonIndentSelect text={text} mode={indentMode} onModeChange={setIndentMode} />
      </div>
      <JsonTextarea
        ref={input}
        id={editorId}
        label={label}
        value={text}
        indentUnit={activeIndentUnit}
        invalid={syntax !== null}
        describedBy={describedBy || undefined}
        onChange={changeText}
      />
      <p id={errorId} role='status' className='min-h-4 text-xs text-destructive'>
        {syntax !== null && t('nodeEditor.notWritten', { line: syntax.line, reason: syntax.reason })}
      </p>
      {conflict && (
        <Alert ref={notice}>
          <AlertTitle>{t('nodeEditor.conflict.title')}</AlertTitle>
          <AlertDescription id={conflictId}>{t('nodeEditor.conflict.description')}</AlertDescription>
          <div className='mt-1 flex flex-wrap gap-2'>
            <Button type='button' size='sm' variant='outline' className='max-md:min-h-11' onClick={onKeepDraft}>
              {t('nodeEditor.conflict.keepDraft')}
            </Button>
            <Button
              type='button'
              size='sm'
              variant='outline'
              className='border-destructive/40 bg-transparent text-destructive hover:border-destructive hover:bg-transparent hover:text-destructive focus-visible:ring-ring max-md:min-h-11 dark:border-destructive/40 dark:bg-transparent dark:hover:border-destructive dark:hover:bg-transparent'
              onClick={onUseJson}
            >
              {t('nodeEditor.conflict.useJson')}
            </Button>
          </div>
        </Alert>
      )}
      {warning !== '' && warningTitle !== undefined && (
        <Alert id={warningId}>
          <AlertTitle>{warningTitle}</AlertTitle>
          <AlertDescription>
            <pre className='font-mono text-xs whitespace-pre-wrap'>{warning}</pre>
          </AlertDescription>
        </Alert>
      )}
    </section>
  );
}
