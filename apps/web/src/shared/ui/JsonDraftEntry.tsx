import type { JSONPath } from 'jsonc-parser';
import { Eye, EyeOff } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '../i18n';
import { jsonTargetSelection } from '../lib/jsonc';
import { useRawEditorIndent } from '../lib/rawIndent';
import { Button } from './Button';
import { JsonIndentSelect } from './JsonIndentSelect';
import { JsonTextarea, type JsonTextareaHandle } from './JsonTextarea';
import { resolveIndentUnit } from './JsonTextarea.lib';
import { Alert, AlertDescription, AlertTitle } from './shadcn/alert';

type EntryMaskReason = 'none' | 'secrets' | 'unknownFields' | 'syntaxError';

function maskedReasonKey(reason: EntryMaskReason) {
  switch (reason) {
    case 'syntaxError':
      return 'jsonMask.statusSyntaxError' as const;
    case 'unknownFields':
      return 'jsonMask.statusUnknownFields' as const;
    case 'none':
    case 'secrets':
      return 'jsonMask.statusSecrets' as const;
  }
}

export interface JsonRevealTarget {
  readonly id: number;
  readonly targetPath: JSONPath;
  readonly sourcePath?: JSONPath;
}

export function JsonDraftEntry({
  editorId,
  label,
  editor: {
    text,
    readOnly = false,
    maskedOffsets,
    maskReason = 'none',
    showSecretBar = false,
    toggleReveal,
    syntax,
    placeholderLine = null,
    conflict,
    warning,
    changeText,
    keepDraft,
    replaceWithJson,
  },
  warningTitle,
  onReplace,
  active = true,
  revealTarget = null,
}: {
  editorId: string;
  label: string;
  editor: {
    text: string;
    readOnly?: boolean;
    maskedOffsets?: ReadonlySet<number>;
    maskReason?: EntryMaskReason;
    showSecretBar?: boolean;
    toggleReveal?: () => void;
    syntax: { line: number; reason: string } | null;
    placeholderLine?: number | null;
    conflict: boolean;
    warning: string;
    changeText: (value: string) => void;
    keepDraft: () => void;
    replaceWithJson: () => void;
  };
  warningTitle?: string;
  onReplace?: () => void;
  active?: boolean;
  revealTarget?: JsonRevealTarget | null;
}) {
  const { t } = useTranslation(SHARED_NS);
  const { mode: indentMode, setMode: setIndentMode } = useRawEditorIndent();
  const activeIndentUnit = resolveIndentUnit(text, indentMode);
  const input = useRef<JsonTextareaHandle>(null);
  const notice = useRef<HTMLDivElement>(null);
  const handledRevealId = useRef<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const errorId = `${editorId}-error`;
  const conflictId = `${editorId}-conflict`;
  const warningId = `${editorId}-warning`;
  const hasError = syntax !== null || placeholderLine !== null;
  const describedBy = [
    hasError ? errorId : '',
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

  useLayoutEffect(
    function revealTargetSelection() {
      if (!active || revealTarget === null || revealTarget.id === handledRevealId.current) {
        return;
      }

      handledRevealId.current = revealTarget.id;

      const range = jsonTargetSelection(text, revealTarget.targetPath, revealTarget.sourcePath);

      if (range !== null) {
        input.current?.select(range.offset, range.length);
      } else {
        input.current?.select(0, 0);
      }
    },
    [active, revealTarget, text]
  );

  function onToggleReveal() {
    if (toggleReveal === undefined) return;
    const nextMasked = !readOnly;
    toggleReveal();
    setAnnouncement(nextMasked ? t('jsonMask.announcedMasked') : t('jsonMask.announcedRevealed'));
  }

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
      <div className='flex flex-wrap items-center justify-between gap-2'>
        {showSecretBar ? (
          <span className='text-xs text-muted-foreground'>
            {readOnly ? t(maskedReasonKey(maskReason)) : t('jsonMask.statusRevealed')}
          </span>
        ) : (
          <span />
        )}
        <div className='ml-auto flex flex-wrap items-center gap-2'>
          {showSecretBar && toggleReveal !== undefined && (
            <Button
              type='button'
              size='sm'
              variant={readOnly ? 'outline' : 'ghost'}
              aria-controls={editorId}
              className='max-md:min-h-11 pointer-coarse:min-h-11'
              onClick={onToggleReveal}
            >
              {readOnly ? <Eye aria-hidden='true' /> : <EyeOff aria-hidden='true' />}
              {readOnly ? t('jsonMask.showSecrets') : t('jsonMask.hideSecrets')}
            </Button>
          )}
          <JsonIndentSelect text={text} mode={indentMode} onModeChange={setIndentMode} />
        </div>
      </div>
      <span role='status' className='sr-only'>
        {announcement}
      </span>
      <JsonTextarea
        ref={input}
        id={editorId}
        label={label}
        value={text}
        readOnly={readOnly}
        maskedOffsets={maskedOffsets}
        indentUnit={activeIndentUnit}
        invalid={hasError}
        describedBy={describedBy || undefined}
        onChange={changeText}
      />
      <p id={errorId} role='status' className='min-h-4 text-xs text-destructive'>
        {syntax !== null && t('nodeEditor.notWritten', { line: syntax.line, reason: syntax.reason })}
        {syntax === null && placeholderLine !== null && t('jsonMask.placeholderError', { line: placeholderLine })}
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
