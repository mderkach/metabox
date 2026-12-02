import { Autocomplete as AutocompletePrimitive } from '@base-ui/react/autocomplete';
import { XIcon } from 'lucide-react';
import { useId, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '../i18n';
import { cn } from '../lib/utils';
import { Badge } from './shadcn/badge';
import { offeredSuggestions, type TokenSuggestion } from './TokenInput.lib';
import { TokenInputSuggestions } from './TokenInputSuggestions';

const SEPARATOR = /[\s,]+/;

interface DraftState {
  typed: string;
  included: boolean;
  tokens: readonly string[];
}

type BaseUIKeyEvent = KeyboardEvent<HTMLInputElement> & { preventBaseUIHandler?: () => void };

function sameTokens(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

/**
 * Short values typed one by one: each one is a chip. Enter, a comma or a space
 * (or `separator`) closes a value, and a pasted list splits into chips by itself.
 *
 * When the text being typed passes `isValid` (or no validator is given), it is
 * already the last item of `value` so a form that writes on change does not lose
 * an unclosed value; incomplete text stays out of `value` and is not closed on Enter.
 * Backspace in an empty field takes the last chip back into the field for editing.
 *
 * With `suggestions` the field is a combobox: a list opens on focus and narrows
 * as you type, arrows move the highlight, Enter or Tab take it as a chip,
 * Escape closes the list. Nothing is highlighted until an arrow is pressed, so
 * Enter after free typing still closes a valid typed value.
 */
export function TokenInput({
  value,
  onValueChange,
  label,
  isValid,
  tokenLabel,
  pasteFilter,
  suggestions,
  description,
  hintId,
  separator = SEPARATOR,
  distinct = true,
  ref,
  className,
  placeholder,
  onBlur,
  onFocus,
  ...props
}: Omit<ComponentProps<'input'>, 'value' | 'defaultValue' | 'onChange'> & {
  value: readonly string[];
  onValueChange: (value: string[]) => void;
  /** Name of the field: the chip list and the remove buttons are named after it. */
  label: string;
  /** A chip that fails it is marked as an error; the form says why. */
  isValid?: (token: string) => boolean;
  /** A name shown on the chip before its value, such as a device for its address. */
  tokenLabel?: (token: string) => string | undefined;
  /** Pasted text before it splits into chips, such as a list without its comment lines. */
  pasteFilter?: (text: string) => string;
  /** Text under the field, such as its hint or error: the suggestion list opens below it, not over it. */
  description?: ReactNode;
  /** ID of the caller's input hint: replaced in `aria-describedby` by the suggestion footer while open with an Enter action. */
  hintId?: string;
  /** Values to offer for the closed chips; one that is already a chip is not offered either way. */
  suggestions?: (tokens: readonly string[]) => readonly TokenSuggestion[];
  /** What closes a value when typed or pasted; Enter closes it once valid. */
  separator?: RegExp;
  /** A repeated value is dropped. */
  distinct?: boolean;
}) {
  const { t } = useTranslation(SHARED_NS);
  const [draftState, setDraftState] = useState<DraftState | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const footerId = useId();
  const field = useRef<HTMLDivElement | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<TokenSuggestion | null>(null);
  const active =
    draftState !== null &&
    (draftState.included
      ? value.at(-1) === draftState.typed && sameTokens(value.slice(0, -1), draftState.tokens)
      : sameTokens(value, draftState.tokens));
  const draft = active ? draftState.typed : '';
  const tokens = active && draftState.included ? value.slice(0, -1) : value;
  const canInclude = (text: string) => text !== '' && (isValid === undefined || isValid(text));
  const canAddDraft = canInclude(draft);
  const offered = suggestions === undefined ? [] : offeredSuggestions(suggestions(tokens), tokens, draft);
  const listShown = listOpen && offered.length > 0;
  const picked = listShown ? (highlighted ?? undefined) : undefined;
  const footerShown = listShown && (draft !== '' || picked !== undefined);
  const describedBy = [props['aria-describedby'], footerShown ? footerId : hintId]
    .filter((id) => id !== undefined && id !== '')
    .join(' ');
  const Field = suggestions === undefined ? 'input' : AutocompletePrimitive.Input;

  const unique = (values: readonly string[]) => (distinct ? [...new Set(values)] : [...values]);

  const setRef = (element: HTMLInputElement | null) => {
    input.current = element;

    if (typeof ref === 'function') {
      ref(element);
    } else if (ref !== null && ref !== undefined) {
      ref.current = element;
    }
  };

  const type = (text: string) => {
    const parts = text.split(separator);
    const tail = parts.pop() ?? '';
    const closed = unique([...tokens, ...parts.filter((part) => part.length > 0)]);
    const included = canInclude(tail);
    const nextValue = included ? [...closed, tail] : closed;

    setDraftState(tail === '' ? null : { typed: tail, included, tokens: closed });

    if (!sameTokens(nextValue, value)) {
      onValueChange(nextValue);
    }
  };

  const close = () => {
    setDraftState(null);

    if (draft === '') {
      return;
    }

    const closed = unique([...tokens, draft]);

    if (!sameTokens(closed, value)) {
      onValueChange(closed);
    }
  };

  const accept = (suggestion: string) => {
    setDraftState(null);
    setHighlighted(null);
    onValueChange(unique([...tokens, suggestion]));
  };

  const remove = (index: number) => {
    const nextTokens = tokens.filter((_, at) => at !== index);
    const included = canInclude(draft);
    const nextValue = included ? [...nextTokens, draft] : nextTokens;

    if (draft !== '') {
      setDraftState({ typed: draft, included, tokens: nextTokens });
    }

    onValueChange(nextValue);
    input.current?.focus();
  };

  return (
    <TokenInputSuggestions
      items={suggestions === undefined ? undefined : offered}
      label={label}
      typed={draft}
      canAddTyped={canAddDraft}
      open={listOpen}
      highlighted={picked ?? null}
      footerId={footerId}
      onOpenChange={setListOpen}
      onAccept={accept}
      onHighlight={(suggestion) => {
        setHighlighted((current) => (current?.value === suggestion?.value ? current : suggestion));
      }}
      anchor={field}
    >
      <div
        ref={field}
        data-token-suggestions-open={listShown || undefined}
        className='flex w-full min-w-0 flex-col gap-1.5'
      >
        <div
          className={cn(
            'flex min-h-8 w-full min-w-0 flex-wrap items-center gap-1 rounded-lg border border-input bg-transparent px-1 py-1 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-[input[aria-invalid=true]]:border-destructive has-[input[aria-invalid=true]]:ring-3 has-[input[aria-invalid=true]]:ring-destructive/20 dark:bg-input/30 dark:has-[input[aria-invalid=true]]:border-destructive/50',
            className
          )}
        >
          {tokens.length > 0 && (
            // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- `display: contents` drops the implicit list role in Safari
            <ul role='list' aria-label={t('tokenInput.values', { label })} className='contents'>
              {tokens.map((token, index) => {
                const invalid = isValid?.(token) === false;
                const name = tokenLabel?.(token);

                return (
                  <li key={`${String(index)}:${token}`} className='max-w-full min-w-0'>
                    <Badge
                      variant='secondary'
                      aria-invalid={invalid || undefined}
                      className='h-6 max-w-full gap-0.5 pr-0.5 font-mono pointer-coarse:h-8'
                    >
                      {name !== undefined && (
                        <>
                          <span className='mr-0.5 min-w-0 truncate font-sans' title={name}>
                            {name}
                          </span>{' '}
                        </>
                      )}
                      <span
                        className={cn('min-w-0 truncate', name !== undefined && 'text-muted-foreground')}
                        title={token}
                      >
                        {token}
                      </span>
                      {invalid && <span className='sr-only'>{t('tokenInput.invalid')}</span>}
                      <button
                        type='button'
                        aria-label={t('tokenInput.remove', { value: token })}
                        className='inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:size-7'
                        onClick={() => {
                          remove(index);
                        }}
                      >
                        <XIcon className='size-3' aria-hidden='true' />
                      </button>
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}
          <Field
            ref={setRef}
            value={draft}
            placeholder={tokens.length === 0 ? placeholder : undefined}
            className='h-6 min-w-24 flex-1 bg-transparent px-1.5 font-mono text-base outline-none placeholder:text-muted-foreground md:text-sm'
            onChange={(event) => {
              type(event.target.value);
            }}
            // A one-line field drops line breaks from pasted text, and a list
            // copied one value per line would glue into one value.
            onPaste={(event) => {
              const text = event.clipboardData.getData('text');
              const pasted = pasteFilter === undefined ? text : pasteFilter(text);
              const { selectionStart, selectionEnd } = event.currentTarget;

              event.preventDefault();
              type(
                `${draft.slice(0, selectionStart ?? draft.length)}${pasted}${draft.slice(selectionEnd ?? draft.length)}`
              );
            }}
            onKeyDown={(event: BaseUIKeyEvent) => {
              if (event.key === 'Tab' && !event.shiftKey && picked !== undefined) {
                event.preventDefault();
                accept(picked.value);
              } else if (event.key === 'Enter' && draft !== '' && picked === undefined) {
                event.preventDefault();

                if (canAddDraft || suggestions === undefined) {
                  close();
                } else {
                  // Keep Base UI's suggestion list open so arrows can still pick from it after an incomplete Enter.
                  event.preventBaseUIHandler?.();
                }
              } else if (event.key === 'Backspace' && draft === '' && tokens.length > 0) {
                event.preventDefault();

                const last = tokens.at(-1) ?? '';
                const rest = tokens.slice(0, -1);
                const included = canInclude(last);
                const nextValue = included ? [...rest, last] : rest;

                setDraftState({ typed: last, included, tokens: rest });

                if (!sameTokens(nextValue, value)) {
                  onValueChange(nextValue);
                }
              }
            }}
            onFocus={(event) => {
              setListOpen(true);
              onFocus?.(event);
            }}
            onBlur={(event) => {
              // Chip removal moves focus inside the field container before returning it to the input.
              if (event.relatedTarget instanceof Node && field.current?.contains(event.relatedTarget) === true) {
                return;
              }

              setListOpen(false);
              close();
              onBlur?.(event);
            }}
            {...props}
            aria-describedby={describedBy === '' ? undefined : describedBy}
          />
        </div>
        {description}
      </div>
    </TokenInputSuggestions>
  );
}
