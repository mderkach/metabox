import { X } from 'lucide-react';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { useFocusReturn } from '@shared/lib/useFocusReturn';
import { cn } from '@shared/lib/utils';
import { Button, SECTION_HEADING, SURFACE, SURFACE_HEAD, SheetTitle } from '@shared/ui';

const PANEL_STEP: Readonly<Partial<Record<string, 1 | -1>>> = { ArrowDown: 1, ArrowUp: -1 };
const HEADING = cn(
  '-mx-1.5 -my-0.5 min-w-0 grow rounded-md px-1.5 py-0.5 wrap-anywhere outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
  SECTION_HEADING
);

/**
 * Section node panel beside the list: the add form and the picked node open in it,
 * and nodes stay in place and do not shift down. The structure is the same
 * as in the rule and rule set panels; they deliberately have no shared frame — it is
 * deferred while the panel headers diverge.
 *
 * The panel has no dictionary of its own: the title is named by the page, which knows
 * which form is open, and the close label is shared with the other panels.
 *
 * The sheet takes initial focus through `sheetTitleRef`.
 *
 * `onStep` moves to the neighbouring node with the up and down arrows while the title has focus,
 * as it has on opening: inside the form the arrows belong to the fields and tabs.
 */
export function ConfigNodePanel({
  title,
  actions,
  sheetTitleRef,
  onClose,
  onStep,
  children,
  bounded = false,
}: {
  title: string;
  bounded?: boolean;
  /** Actions on the open node: header, before the close button. */
  actions?: ReactNode;
  sheetTitleRef?: RefObject<HTMLHeadingElement | null>;
  onClose: () => void;
  onStep?: (step: 1 | -1) => void;
  /** The add form or the editor of the picked node. */
  children: ReactNode;
}) {
  const { t } = useTranslation(SHARED_NS);
  const headingRef = useFocusReturn<HTMLHeadingElement>();
  const sheet = sheetTitleRef !== undefined;
  const headingClass = cn(HEADING, bounded && 'line-clamp-2');

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      onClose();
    }

    const step = PANEL_STEP[event.key];

    if (onStep !== undefined && step !== undefined && event.target === headingRef.current) {
      event.preventDefault();
      onStep(step);
    }
  }

  return (
    // Escape closes the panel: a handler on the container is a common pattern for
    // panels and dialogs, an interactive role on aside is not needed for it.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- see above
    <aside
      aria-label={title}
      onKeyDown={onKeyDown}
      className={cn(
        'flex min-h-0 flex-col overflow-hidden',
        !sheet && ['w-full max-w-md shrink-0 max-lg:max-h-[70vh] lg:sticky lg:top-0', SURFACE],
        bounded && 'lg:max-h-[max(20rem,calc(100svh-14rem))]'
      )}
    >
      <header className={cn('flex items-center gap-2.5', SURFACE_HEAD)}>
        {sheet ? (
          <SheetTitle ref={sheetTitleRef} tabIndex={-1} className={headingClass} title={bounded ? title : undefined}>
            {title}
          </SheetTitle>
        ) : (
          <h2 ref={headingRef} tabIndex={-1} className={headingClass} title={bounded ? title : undefined}>
            {title}
          </h2>
        )}
        {actions !== undefined && <div className='flex shrink-0 items-center gap-0.5'>{actions}</div>}
        <Button variant='outline' size='icon-sm' aria-label={t('action.closePanel')} onClick={onClose}>
          <X />
        </Button>
      </header>

      <div className={cn('flex min-h-0 grow flex-col gap-4 overflow-y-auto p-4', bounded && 'scroll-pb-16')}>
        {children}
      </div>
    </aside>
  );
}
