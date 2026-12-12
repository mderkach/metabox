import type { JSONPath } from 'jsonc-parser';
import { ChevronDown, ChevronUp, Eye, EyeOff, WrapText } from 'lucide-react';
import { useDeferredValue, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

import {
  findIntroducedMaskPlaceholders,
  MASK_REASON,
  maskJsoncText,
  type ConfigIssue,
  type MaskReason,
} from '@entities/Config';
import { SHARED_NS } from '@shared/i18n';
import { jsonPathRange, lineOfOffset } from '@shared/lib/jsonc';
import { useRawEditorIndent } from '@shared/lib/rawIndent';
import { cn } from '@shared/lib/utils';
import {
  Badge,
  Button,
  JsonIndentSelect,
  JsonTextarea,
  type JsonTextareaHandle,
  resolveIndentUnit,
  SearchInput,
} from '@shared/ui';

import { CONFIG_RAW_EDITOR_NS } from '../i18n/ConfigRawEditor.namespace.generated';
import { findMatches, useRawEditorWrap } from '../lib';
import { parseError } from '../lib/ConfigRawEditor.error';
import { ConfigRawFooter } from './ConfigRawFooter';
import { ConfigRawOutline } from './ConfigRawOutline';

export interface ConfigRawEditorHandle {
  selectPath: (path: JSONPath) => boolean;
}

const LINE_FEED = 10;

function offsetOfLine(text: string, targetLine: number): number {
  if (targetLine <= 1) return 0;
  let line = 1;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === LINE_FEED) {
      line += 1;
      if (line === targetLine) return index + 1;
    }
  }

  return text.length;
}

function maskStatusKey(reason: MaskReason) {
  switch (reason) {
    case MASK_REASON.SyntaxError:
      return 'jsonMask.statusSyntaxError' as const;
    case MASK_REASON.UnknownFields:
      return 'jsonMask.statusUnknownFields' as const;
    case MASK_REASON.None:
    case MASK_REASON.Secrets:
      return 'jsonMask.statusSecrets' as const;
  }
}

/**
 * Editing the whole config as text.
 *
 * A parse error does not erase the input or roll back the field: the text stays in
 * the form the user is typing it, and the message is shown beside it.
 * Without this there would be no way to fix a typo — the field would reset on every
 * unclosed tag.
 */
export function ConfigRawEditor({
  ref,
  text,
  baseText,
  onChange,
  issues,
  revealPath,
}: {
  ref?: Ref<ConfigRawEditorHandle>;
  text: string;
  /** Applied config text used as baseline for detecting newly pasted mask placeholders. */
  baseText?: string;
  onChange: (text: string) => void;
  issues: ConfigIssue[];
  revealPath?: JSONPath;
}) {
  const { t } = useTranslation(CONFIG_RAW_EDITOR_NS);
  const [draft, setDraft] = useState(text);
  const [prevText, setPrevText] = useState(text);
  const [initialBase] = useState(() => baseText ?? text);
  const [query, setQuery] = useState('');
  const [match, setMatch] = useState(0);
  const [isRevealed, setIsRevealed] = useState(false);
  const [everHidden, setEverHidden] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const { wrap, toggle: toggleWrap } = useRawEditorWrap();
  const { mode: indentMode, setMode: setIndentMode } = useRawEditorIndent();

  if (text !== prevText) {
    setPrevText(text);
    if (text !== draft) {
      setDraft(text);
      setMatch(0);
    }
  }

  const effectiveBaseText = baseText ?? initialBase;
  const checkedDraft = useDeferredValue(draft);
  const activeProjection = useMemo(() => (isRevealed ? null : maskJsoncText(draft, [])), [draft, isRevealed]);
  const deferredProjection = useMemo(
    () => (isRevealed ? maskJsoncText(checkedDraft, []) : null),
    [checkedDraft, isRevealed]
  );
  const hasHiddenContent = isRevealed
    ? (deferredProjection?.hasHiddenContent ?? false)
    : (activeProjection?.hasHiddenContent ?? false);
  const maskReason = isRevealed
    ? (deferredProjection?.reason ?? MASK_REASON.None)
    : (activeProjection?.reason ?? MASK_REASON.None);
  const isMasked = !isRevealed && hasHiddenContent;
  const displayedText = isMasked && activeProjection !== null ? activeProjection.text : draft;
  const maskedOffsets = isMasked && activeProjection !== null ? activeProjection.maskedOffsets : undefined;
  const activeIndentUnit = resolveIndentUnit(displayedText, indentMode);

  if (hasHiddenContent && !everHidden) {
    setEverHidden(true);
  }

  const showSecretControls = hasHiddenContent || everHidden;

  const editorRef = useRef<JsonTextareaHandle>(null);
  const revealKey = revealPath === undefined ? undefined : JSON.stringify(revealPath);
  const revealedKeyRef = useRef<string | undefined>(undefined);

  useImperativeHandle(
    ref,
    () => ({
      selectPath(path) {
        const range = jsonPathRange(displayedText, path);
        if (range === null) return false;
        editorRef.current?.select(range.offset, range.length);
        return true;
      },
    }),
    [displayedText]
  );

  useEffect(
    function revealRuleNode() {
      if (revealPath === undefined || revealKey === undefined || revealedKeyRef.current === revealKey) {
        return;
      }

      revealedKeyRef.current = revealKey;

      const range = jsonPathRange(displayedText, revealPath);

      if (range !== null) {
        editorRef.current?.select(range.offset, range.length);
      }
    },
    [displayedText, revealKey, revealPath]
  );

  const matches = useMemo(() => findMatches(displayedText, query), [displayedText, query]);
  const lines = useMemo(() => displayedText.split('\n').length, [displayedText]);
  // The parse error is found by a pass over the whole text, and a frame of lag does not
  // matter for it — it is deferred behind the input. Highlighting cannot be deferred: the field is
  // transparent over it, and a lagging layer would diverge from the text under the caret.
  const error = useMemo(() => parseError(t, checkedDraft), [t, checkedDraft]);
  const placeholderIssues = useMemo(
    () => findIntroducedMaskPlaceholders(checkedDraft, effectiveBaseText, []),
    [checkedDraft, effectiveBaseText]
  );

  function goToOffset(at: number, length: number) {
    editorRef.current?.select(at, length);
  }

  function goToMatch(next: number) {
    if (next >= matches.length) {
      return;
    }

    setMatch(next);
    goToOffset(matches[next], query.length);
  }

  function onToggleReveal() {
    const nextRevealed = !isRevealed;
    setIsRevealed(nextRevealed);
    setMatch(0);
    setAnnouncement(t(nextRevealed ? 'jsonMask.announcedRevealed' : 'jsonMask.announcedMasked', { ns: SHARED_NS }));
  }

  return (
    <section className='flex min-h-56 grow flex-col gap-3'>
      <div className='flex shrink-0 flex-wrap items-center gap-2'>
        <SearchInput
          value={query}
          onValueChange={(next) => {
            setQuery(next);
            setMatch(0);
          }}
          placeholder={t('search.placeholder')}
          aria-label={t('search.label')}
        />

        {query.length > 0 && (
          <>
            <p role='status' className='text-xs text-muted-foreground tabular-nums'>
              {matches.length === 0
                ? t(isMasked ? 'search.emptyMasked' : 'search.empty')
                : t('search.position', { current: match + 1, total: matches.length })}
            </p>
            <Button
              variant='outline'
              size='icon-sm'
              aria-label={t('search.previous')}
              disabled={matches.length === 0}
              onClick={() => {
                goToMatch((match - 1 + matches.length) % matches.length);
              }}
            >
              <ChevronUp />
            </Button>
            <Button
              variant='outline'
              size='icon-sm'
              aria-label={t('search.next')}
              disabled={matches.length === 0}
              onClick={() => {
                goToMatch((match + 1) % matches.length);
              }}
            >
              <ChevronDown />
            </Button>
          </>
        )}

        <div className='ml-auto flex flex-wrap items-center gap-2'>
          <ConfigRawOutline text={displayedText} onJump={goToOffset} />

          <JsonIndentSelect text={displayedText} mode={indentMode} onModeChange={setIndentMode} />

          <Button
            variant='ghost'
            size='icon-sm'
            aria-pressed={wrap}
            aria-label={t('wrap')}
            onClick={toggleWrap}
            className={cn(
              'text-muted-foreground hover:text-foreground',
              wrap && 'bg-selected text-foreground ring-1 ring-selected-edge'
            )}
          >
            <WrapText />
          </Button>

          {showSecretControls && (
            <>
              {isMasked && (
                <Badge variant='secondary' className='h-auto py-1 text-xs font-normal'>
                  {t(maskStatusKey(maskReason), { ns: SHARED_NS })}
                </Badge>
              )}
              <Button
                type='button'
                size='sm'
                variant={isMasked ? 'outline' : 'ghost'}
                aria-controls='config-raw'
                className='max-md:min-h-11 pointer-coarse:min-h-11'
                onClick={onToggleReveal}
              >
                {isMasked ? <Eye aria-hidden='true' /> : <EyeOff aria-hidden='true' />}
                {t(isMasked ? 'jsonMask.showSecrets' : 'jsonMask.hideSecrets', { ns: SHARED_NS })}
              </Button>
            </>
          )}
        </div>
      </div>

      {showSecretControls && (
        <span role='status' className='sr-only'>
          {announcement}
        </span>
      )}

      <JsonTextarea
        ref={editorRef}
        id='config-raw'
        label={t('editor.label')}
        value={displayedText}
        readOnly={isMasked}
        maskedOffsets={maskedOffsets}
        indentUnit={activeIndentUnit}
        invalid={error !== null || placeholderIssues.length > 0}
        wrap={wrap}
        height='fill'
        onChange={(next) => {
          if (isMasked) return;
          if (!isRevealed) setIsRevealed(true);
          setDraft(next);
          onChange(next);
          setMatch(0);
        }}
        className='grow'
      />

      <ConfigRawFooter
        lines={lines}
        error={error}
        placeholderLine={placeholderIssues[0]?.line ?? null}
        issues={issues}
        onJumpIssue={(offset) => {
          const clamped = Math.min(offset, draft.length);
          if (isMasked) {
            const targetLine = lineOfOffset(draft, clamped);
            goToOffset(offsetOfLine(displayedText, targetLine), 0);
          } else {
            goToOffset(clamped, 0);
          }
        }}
      />
    </section>
  );
}
