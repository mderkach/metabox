import { memo, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '../i18n';
import { cn } from '../lib/utils';
import {
  indentLines,
  indentUnit as detectIndentUnit,
  lineIndexOf,
  newlineIndent,
  replaceText,
  toJsonTokens,
  type JsonToken,
} from './JsonTextarea.lib';
import { JSON_CODE, JSON_HEIGHT, JSON_LAYER, JSON_LAYOUT, SURFACE } from './styles';

/** A selection is placed in the middle of the visible area, not at its edge. */
const HALVES = 2;

/** Keys that do not cancel a pressed Escape: Shift is held down before Shift+Tab. */
const RELEASE_KEYS = new Set(['Escape', 'Shift', 'Tab']);

interface HighlightLine {
  id: number;
  text: string;
  followedByColon: boolean;
  tokens: readonly JsonToken[];
}

interface HighlightState {
  value: string;
  maskedOffsets: ReadonlySet<number> | undefined;
  hasBlockComment: boolean;
  nextId: number;
  lines: readonly HighlightLine[];
}

function tokenizeLine(
  text: string,
  followedByColon: boolean,
  maskedOffsets?: ReadonlySet<number>,
  baseOffset = 0
): readonly JsonToken[] {
  if (text.length === 0) {
    return [];
  }

  if (!followedByColon) {
    return toJsonTokens(text, maskedOffsets, baseOffset);
  }

  const tokens = toJsonTokens(`${text}:`, maskedOffsets, baseOffset);
  tokens.pop();

  return tokens;
}

function computeFollowedByColon(rawLines: readonly string[]): boolean[] {
  const flags = Array.from<boolean>({ length: rawLines.length }).fill(false);
  let nextStartsWithColon = false;

  for (let index = rawLines.length - 1; index >= 0; index -= 1) {
    const trimmed = rawLines[index].trimStart();

    flags[index] = nextStartsWithColon;

    if (trimmed.length > 0) {
      nextStartsWithColon = trimmed.startsWith(':');
    }
  }

  return flags;
}

function splitTokensByLine(tokens: readonly JsonToken[], lineCount: number): JsonToken[][] {
  const perLine: JsonToken[][] = Array.from({ length: lineCount }, () => []);
  let lineIndex = 0;

  for (const token of tokens) {
    if (!token.text.includes('\n')) {
      perLine[lineIndex]?.push(token);
      continue;
    }

    const parts = token.text.split('\n');

    for (const [partIndex, part] of parts.entries()) {
      if (partIndex > 0) {
        lineIndex += 1;
      }

      if (part.length > 0) {
        perLine[lineIndex]?.push({ text: part, tone: token.tone });
      }
    }
  }

  return perLine;
}

function buildFullHighlightState(value: string, startId: number, maskedOffsets?: ReadonlySet<number>): HighlightState {
  const rawLines = value.split('\n');
  const hasBlockComment = value.includes('/*');

  if (hasBlockComment) {
    const perLine = splitTokensByLine(toJsonTokens(value, maskedOffsets, 0), rawLines.length);

    return {
      value,
      maskedOffsets,
      hasBlockComment: true,
      nextId: startId + rawLines.length,
      lines: rawLines.map((text, index) => ({
        id: startId + index,
        text,
        followedByColon: false,
        tokens: perLine[index],
      })),
    };
  }

  const colonFlags = computeFollowedByColon(rawLines);
  let lineOffset = 0;

  return {
    value,
    maskedOffsets,
    hasBlockComment: false,
    nextId: startId + rawLines.length,
    lines: rawLines.map((text, index) => {
      const tokens = tokenizeLine(text, colonFlags[index], maskedOffsets, lineOffset);
      lineOffset += text.length + 1;

      return {
        id: startId + index,
        text,
        followedByColon: colonFlags[index],
        tokens,
      };
    }),
  };
}

function updateHighlightState(
  previous: HighlightState,
  value: string,
  maskedOffsets?: ReadonlySet<number>
): HighlightState {
  const hasBlockComment = value.includes('/*');
  const hasMasks = maskedOffsets !== undefined && maskedOffsets.size > 0;
  const hadMasks = previous.maskedOffsets !== undefined && previous.maskedOffsets.size > 0;

  if (hasBlockComment || previous.hasBlockComment || hasMasks || hadMasks) {
    return buildFullHighlightState(value, previous.nextId, maskedOffsets);
  }

  const nextRaw = value.split('\n');
  const colonFlags = computeFollowedByColon(nextRaw);
  const prevLines = previous.lines;
  const prevLen = prevLines.length;
  const nextLen = nextRaw.length;

  let prefix = 0;

  while (
    prefix < prevLen &&
    prefix < nextLen &&
    prevLines[prefix].text === nextRaw[prefix] &&
    prevLines[prefix].followedByColon === colonFlags[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;

  while (
    suffix < prevLen - prefix &&
    suffix < nextLen - prefix &&
    prevLines[prevLen - 1 - suffix].text === nextRaw[nextLen - 1 - suffix] &&
    prevLines[prevLen - 1 - suffix].followedByColon === colonFlags[nextLen - 1 - suffix]
  ) {
    suffix += 1;
  }

  const lines: HighlightLine[] = [];
  let nextId = previous.nextId;

  for (let index = 0; index < prefix; index += 1) {
    lines.push(prevLines[index]);
  }

  const prevMiddleEnd = prevLen - suffix;
  const nextMiddleEnd = nextLen - suffix;

  for (let index = prefix; index < nextMiddleEnd; index += 1) {
    const id = index < prevMiddleEnd ? prevLines[index].id : nextId++;

    lines.push({
      id,
      text: nextRaw[index],
      followedByColon: colonFlags[index],
      tokens: tokenizeLine(nextRaw[index], colonFlags[index]),
    });
  }

  for (let index = prevMiddleEnd; index < prevLen; index += 1) {
    lines.push(prevLines[index]);
  }

  return { value, maskedOffsets, hasBlockComment: false, nextId, lines };
}

function JsonHighlightLineProto({ tokens }: { tokens: readonly JsonToken[] }) {
  if (tokens.length === 0) {
    return <span className='block'>{'\n'}</span>;
  }

  return (
    <span className='block'>
      {tokens.map((token, index) => (
        <span key={index} className={token.tone}>
          {token.text}
        </span>
      ))}
    </span>
  );
}

const JsonHighlightLine = memo(JsonHighlightLineProto);

function JsonGutterProto({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className='px-2.5 text-muted-foreground/60 tabular-nums'>
          {index + 1}
        </div>
      ))}
    </>
  );
}

const JsonGutter = memo(JsonGutterProto);

export interface JsonTextareaHandle {
  /** Focus the field, select the range and scroll it to the middle of the visible area. */
  select: (offset: number, length: number) => void;
}

/**
 * JSON text field with highlighting and line numbers.
 *
 * Highlighting is drawn as a layer under a transparent `textarea`, not by a code editor:
 * a ready-made editor weighs more than the whole panel, and tokens come from the
 * `jsonc-parser` scanner, which is already a dependency for config parsing.
 * Because of the overlay, font metrics of the layers must match to the pixel, so
 * font size and line height are set by one constant for all of them.
 *
 * Tab and Shift+Tab indent the selected lines with the unit of the text itself. Escape frees
 * Tab for one press, so the keyboard can leave the field: the first Escape does not reach the
 * panel around, the second one does. The keys are told to a screen reader in the field description.
 *
 * There is no line numbering in wrap mode: the number column draws one row per
 * number, while a wrapped line takes several. They can be reconciled only by
 * measuring each line's height, and for that the highlight layer would have to be
 * split by lines.
 */
export function JsonTextarea({
  ref,
  id,
  label,
  value,
  onChange,
  indentUnit,
  wrap = false,
  height = 'content',
  invalid = false,
  readOnly = false,
  maskedOffsets,
  describedBy,
  className,
}: {
  ref?: Ref<JsonTextareaHandle>;
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Active indent string for Tab, Shift+Tab, and Enter; defaults to the unit detected from `value`. */
  indentUnit?: string;
  wrap?: boolean;
  /** `fill` takes the height the parent gives and scrolls inside, `content` grows with the text. */
  height?: 'fill' | 'content';
  invalid?: boolean;
  readOnly?: boolean;
  /** Start offsets in `value` of masked projection tokens styled in muted tone. */
  maskedOffsets?: ReadonlySet<number>;
  describedBy?: string;
  className?: string;
}) {
  const { t } = useTranslation(SHARED_NS);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const tabReleased = useRef(false);
  const highlightRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const [highlightState, setHighlightState] = useState(() => buildFullHighlightState(value, 0, maskedOffsets));

  if (highlightState.value !== value || highlightState.maskedOffsets !== maskedOffsets) {
    setHighlightState(updateHighlightState(highlightState, value, maskedOffsets));
  }

  const layout = wrap ? JSON_LAYOUT.Wrap : JSON_LAYOUT.NoWrap;
  const editableDescribedBy = describedBy === undefined ? `${id}-keys` : `${describedBy} ${id}-keys`;
  const fieldDescribedBy = readOnly ? describedBy : editableDescribedBy;

  function syncScroll() {
    const input = inputRef.current;

    if (input === null) {
      return;
    }

    // Scrolling moves the layers directly, bypassing state: on seven hundred lines
    // a render on every scroll frame noticeably jerks the highlight.
    if (highlightRef.current !== null) {
      highlightRef.current.scrollTop = input.scrollTop;
      highlightRef.current.scrollLeft = input.scrollLeft;
    }

    if (gutterRef.current !== null) {
      gutterRef.current.scrollTop = input.scrollTop;
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const input = event.currentTarget;

    if (input.readOnly) {
      return;
    }

    if (!RELEASE_KEYS.has(event.key)) {
      tabReleased.current = false;
    }

    if (event.key === 'Escape' && !tabReleased.current) {
      tabReleased.current = true;
      event.stopPropagation();

      return;
    }

    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();

      const unit = indentUnit ?? detectIndentUnit(input.value);

      replaceText(input, newlineIndent(input.value, input.selectionStart, input.selectionEnd, unit));

      return;
    }

    if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) {
      return;
    }

    if (tabReleased.current) {
      tabReleased.current = false;

      return;
    }

    event.preventDefault();

    const unit = indentUnit ?? detectIndentUnit(input.value);
    const edit = indentLines(input.value, input.selectionStart, input.selectionEnd, unit, event.shiftKey);

    if (edit !== null) {
      replaceText(input, edit);
    }
  }

  /**
   * Height of a text position. Without wrapping a line is a file line. With
   * wrapping the height comes from a highlight layer line: its wrapping is the same.
   */
  function offsetTop(input: HTMLTextAreaElement, at: number): number {
    const lineIndex = lineIndexOf(value, at);

    if (wrap) {
      const line = highlightRef.current?.children.item(lineIndex);

      if (line instanceof HTMLElement) {
        return line.offsetTop;
      }
    }

    // The line step is taken from the DOM, not a constant: the font size is set in `rem` and grows
    // with the browser font setting, while a pixel constant would miss
    // more the farther the line.
    return lineIndex * parseFloat(globalThis.getComputedStyle(input).lineHeight);
  }

  useImperativeHandle(ref, () => ({
    select(at, length) {
      const input = inputRef.current;

      if (input === null) {
        return;
      }

      input.focus();
      input.setSelectionRange(at, at + length);
      // Selection does not scroll the field by itself.
      input.scrollTop = Math.max(0, offsetTop(input, at) - input.clientHeight / HALVES);
      syncScroll();
    },
  }));

  return (
    <div
      className={cn('flex min-h-0 overflow-hidden focus-within:ring-3 focus-within:ring-ring/50', SURFACE, className)}
    >
      {!wrap && (
        <div
          // The column returns when wrapping is turned off with zero scroll,
          // while the field does not lose its own and sends no scroll event: without a check on
          // mount the numbers would start from one above the middle of the file.
          ref={(node) => {
            gutterRef.current = node;
            syncScroll();
          }}
          aria-hidden='true'
          className={cn(
            'shrink-0 overflow-hidden border-r border-border bg-muted/20 py-3 text-right select-none',
            JSON_CODE
          )}
        >
          <JsonGutter count={highlightState.lines.length} />
        </div>
      )}

      <div className='relative min-w-0 grow'>
        <pre
          ref={highlightRef}
          aria-hidden='true'
          className={cn(
            // In forced colors the field text is no longer transparent: the layer would draw
            // the same text a second time under it.
            'pointer-events-none overflow-hidden forced-colors:invisible',
            height === 'fill' ? JSON_HEIGHT.Fill : JSON_HEIGHT.Content,
            JSON_LAYER,
            layout,
            JSON_CODE
          )}
        >
          {highlightState.lines.map((line) => (
            <JsonHighlightLine key={line.id} tokens={line.tokens} />
          ))}
        </pre>

        <textarea
          ref={inputRef}
          id={id}
          aria-label={label}
          aria-invalid={invalid || undefined}
          aria-describedby={fieldDescribedBy}
          readOnly={readOnly}
          spellCheck={false}
          wrap={wrap ? 'soft' : 'off'}
          value={value}
          onScroll={syncScroll}
          onKeyDown={onKeyDown}
          onBlur={() => {
            tabReleased.current = false;
          }}
          onChange={(event) => {
            if (!readOnly) {
              onChange(event.target.value);
            }
          }}
          className={cn(
            'peer absolute inset-0 size-full resize-none overflow-auto bg-transparent text-transparent caret-foreground outline-none',
            JSON_LAYER,
            layout,
            JSON_CODE
          )}
        />
        {!readOnly && (
          <>
            <span id={`${id}-keys`} className='sr-only'>
              {t('jsonTextarea.keys')}
            </span>
            {/* The way out for a sighted keyboard user, over the corner of the field while it has
                focus: a line under the field would shift the layout of every editor. */}
            <span
              aria-hidden='true'
              className='pointer-events-none absolute right-2 bottom-2 hidden rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground peer-focus-visible:block'
            >
              {t('jsonTextarea.leave')}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
