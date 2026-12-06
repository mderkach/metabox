import { useRef, type ReactNode } from 'react';

import { cn } from '@shared/lib/utils';
import { SHEET_BOTTOM, Sheet, SheetContent } from '@shared/ui';

import { ConfigNodePanel } from './ConfigNodePanel';

/**
 * The sheet keeps its last title and body through the closing animation.
 * A fixed editor height keeps the title and tabs in place when switching to short JSON.
 */
export function ConfigNodePanelSheet({
  open,
  title,
  fitContent,
  bounded = false,
  actions,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  fitContent: boolean;
  bounded?: boolean;
  actions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <SheetContent
        side='bottom'
        showCloseButton={false}
        initialFocus={titleRef}
        className={cn(SHEET_BOTTOM, 'max-h-[85svh] gap-0 p-0', !fitContent && 'min-h-[85svh]')}
      >
        <ConfigNodePanel title={title} actions={actions} sheetTitleRef={titleRef} bounded={bounded} onClose={onClose}>
          {children}
        </ConfigNodePanel>
      </SheetContent>
    </Sheet>
  );
}
