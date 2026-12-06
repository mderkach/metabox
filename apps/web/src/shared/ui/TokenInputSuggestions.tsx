import { Autocomplete as AutocompletePrimitive } from '@base-ui/react/autocomplete';
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { SHARED_NS } from '../i18n';
import {
  groupSuggestions,
  scrollParentOf,
  TOKEN_SUGGESTION_SCROLL,
  type TokenSuggestion,
  type TokenSuggestionGroup,
} from './TokenInput.lib';
import { TokenInputOption } from './TokenInputOption';

/** The tallest the list gets, as in its `max-h` class; a longer list scrolls inside. */
const LIST_MAX_REM = 18;
const VIEWPORT_INSET_REM = 0.75;
const LABEL_CLEARANCE_REM = 2.5;

function revealSuggestions(field: HTMLElement, list: HTMLElement, boundary: HTMLElement | undefined): void {
  const scroller = scrollParentOf(field);

  if (scroller === null) return;

  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const height = Math.min(list.scrollHeight, LIST_MAX_REM * rem);
  const clipped = height - list.clientHeight;

  if (
    boundary !== undefined &&
    boundary !== scroller &&
    boundary.contains(scroller) &&
    boundary.scrollHeight > boundary.clientHeight
  ) {
    const bounds = boundary.getBoundingClientRect();
    const fieldBounds = field.getBoundingClientRect();
    const scrollerTop = scroller.getBoundingClientRect().top;
    const viewportTop = bounds.top + VIEWPORT_INSET_REM * rem;
    const labelClearance = LABEL_CLEARANCE_REM * rem;

    if (fieldBounds.top < Math.max(viewportTop, scrollerTop) + labelClearance || clipped > 0) {
      // Reveal the field and its list together inside the scrollable editor section.
      boundary.scrollTop += Math.max(0, scrollerTop - viewportTop);
      const top = Math.max(viewportTop, scroller.getBoundingClientRect().top) + labelClearance;

      const offset = scroller.scrollTop + field.getBoundingClientRect().top - top;

      if (scroller.dispatchEvent(new CustomEvent(TOKEN_SUGGESTION_SCROLL, { cancelable: true, detail: offset }))) {
        scroller.scrollTop = offset;
      }
    }

    return;
  }

  if (clipped > 0) scroller.scrollTop += clipped;
}

type FooterKey = 'tokenInput.enterPick' | 'tokenInput.enterHint' | 'tokenInput.enterIncomplete';

function footerMessage(
  highlighted: TokenSuggestion | null,
  typed: string,
  canAddTyped: boolean
): { key: FooterKey; value?: string; isLabel: boolean } {
  if (highlighted !== null) {
    return {
      key: 'tokenInput.enterPick',
      value: highlighted.label ?? highlighted.value,
      isLabel: highlighted.label !== undefined,
    };
  }

  if (canAddTyped) {
    return { key: 'tokenInput.enterHint', value: typed, isLabel: false };
  }

  return { key: 'tokenInput.enterIncomplete', isLabel: false };
}

/**
 * The suggestion list of `TokenInput`. It wraps the field: the input inside
 * becomes the list's combobox. The list opens under `anchor` (the chip frame
 * with the text under it) and never flips over it; when it does not fit below,
 * the scroll container of the field scrolls up to make room.
 *
 * Without `items` the field is rendered as is, a plain input without a list.
 * Only a picked suggestion reaches `onAccept`: the field keeps its own typing,
 * and Escape on a closed list does not clear the typed text.
 */
export function TokenInputSuggestions({
  items,
  label,
  typed,
  canAddTyped,
  open,
  openOnInputClick,
  highlighted,
  footerId,
  onOpenChange,
  onAccept,
  onHighlight,
  anchor,
  boundary,
  children,
}: {
  items: readonly TokenSuggestion[] | undefined;
  label: string;
  typed: string;
  canAddTyped: boolean;
  open: boolean;
  openOnInputClick?: boolean;
  highlighted: TokenSuggestion | null;
  /** The footer says what Enter does; the input lists it in `aria-describedby`. */
  footerId: string;
  onOpenChange: (open: boolean) => void;
  onAccept: (value: string) => void;
  onHighlight: (suggestion: TokenSuggestion | null) => void;
  anchor: RefObject<HTMLElement | null>;
  boundary?: HTMLElement;
  children: ReactNode;
}) {
  const { t } = useTranslation(SHARED_NS);
  const popup = useRef<HTMLDivElement | null>(null);
  const shown = open && items !== undefined && items.length > 0;
  const hasFooter = typed !== '' || highlighted !== null;
  const footer = footerMessage(highlighted, typed, canAddTyped);
  // The source builds new suggestion objects on every render; the list gets new
  // groups only when what they show changes, or it re-highlights without end.
  const signature = JSON.stringify(items ?? []);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- `signature` stands for `items` by content
  const groups = useMemo(() => groupSuggestions(items ?? []), [signature]);

  useEffect(
    function makeRoomBelow() {
      if (!shown) {
        return;
      }

      let frame = requestAnimationFrame(function waitForRowMeasurement() {
        frame = requestAnimationFrame(function revealList() {
          const list = popup.current;
          const field = anchor.current;

          if (field !== null && list !== null) {
            revealSuggestions(field, list, boundary);
          }
        });
      });

      return function cancelReveal() {
        cancelAnimationFrame(frame);
      };
    },
    [anchor, boundary, shown, items?.length, hasFooter]
  );

  if (items === undefined) {
    return <>{children}</>;
  }

  return (
    <AutocompletePrimitive.Root
      items={groups}
      filter={null}
      itemToStringValue={(item: TokenSuggestion) => item.value}
      value={typed}
      onValueChange={(next, details) => {
        if (details.reason === 'item-press') {
          onAccept(next);
        }
      }}
      open={shown}
      openOnInputClick={openOnInputClick}
      onOpenChange={(next, details) => {
        // The next value is picked from the same list: it stays open after a pick.
        if (next || details.reason !== 'item-press') {
          onOpenChange(next);
        }
      }}
      onItemHighlighted={(item: TokenSuggestion | undefined) => {
        onHighlight(item ?? null);
      }}
    >
      {children}
      <AutocompletePrimitive.Portal>
        <AutocompletePrimitive.Positioner
          anchor={anchor}
          side='bottom'
          align='start'
          sideOffset={4}
          collisionBoundary={boundary}
          // A flip or a shift would lay the list over the label or the hint above it.
          collisionAvoidance={{ side: 'none', align: 'shift', fallbackAxisSide: 'none' }}
          className='isolate z-50'
        >
          <AutocompletePrimitive.Popup
            ref={popup}
            className='flex max-h-[min(18rem,var(--available-height))] w-(--anchor-width) origin-(--transform-origin) flex-col overflow-y-auto overscroll-contain rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 motion-reduce:animate-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0'
          >
            <AutocompletePrimitive.Status className='sr-only'>
              {t('tokenInput.suggestionCount', { count: items.length })}
            </AutocompletePrimitive.Status>
            <AutocompletePrimitive.List aria-label={t('tokenInput.suggestions', { label })} className='p-1'>
              {(group: TokenSuggestionGroup) => (
                <AutocompletePrimitive.Group key={group.value ?? ''} items={group.items}>
                  {group.value !== undefined && (
                    <AutocompletePrimitive.GroupLabel className='px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground'>
                      {group.value}
                    </AutocompletePrimitive.GroupLabel>
                  )}
                  <AutocompletePrimitive.Collection>
                    {(item: TokenSuggestion) => <TokenInputOption key={item.value} suggestion={item} />}
                  </AutocompletePrimitive.Collection>
                </AutocompletePrimitive.Group>
              )}
            </AutocompletePrimitive.List>
            {hasFooter && (
              <p
                id={footerId}
                className='sticky bottom-0 border-t border-border bg-popover px-3 py-1.5 text-xs text-pretty text-muted-foreground'
              >
                {footer.value === undefined ? (
                  t(footer.key)
                ) : (
                  <Trans
                    t={t}
                    i18nKey={footer.key}
                    values={{ value: footer.value }}
                    components={{
                      value: footer.isLabel ? (
                        <span className='font-medium text-foreground' />
                      ) : (
                        <code className='font-mono break-all text-foreground' />
                      ),
                    }}
                  />
                )}
              </p>
            )}
          </AutocompletePrimitive.Popup>
        </AutocompletePrimitive.Positioner>
      </AutocompletePrimitive.Portal>
    </AutocompletePrimitive.Root>
  );
}
