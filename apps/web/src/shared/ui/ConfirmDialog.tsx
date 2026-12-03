import { useId, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react';

import { cn } from '../lib/utils';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from './shadcn/alert-dialog';

/**
 * Confirmation of an action: a question, its consequence, "cancel" and the
 * action. Without `trigger` the dialog is opened by its owner through `open`.
 * The dialog closes before `onConfirm` runs.
 */
export function ConfirmDialog({
  trigger,
  open,
  onOpenChange,
  title,
  description,
  cancelLabel,
  confirmLabel,
  confirmDisabled,
  confirmDescription,
  cancelRef,
  contentClassName,
  children,
  destructive = false,
  finalFocus,
  onConfirm,
}: {
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  confirmDisabled?: boolean;
  confirmDescription?: string;
  cancelRef?: ComponentProps<typeof AlertDialogCancel>['ref'];
  contentClassName?: string;
  children?: ReactNode;
  destructive?: boolean;
  /** Focus after closing when the trigger is gone, as with a menu item. */
  finalFocus?: ComponentProps<typeof AlertDialogContent>['finalFocus'];
  onConfirm: () => void;
}) {
  const [ownOpen, setOwnOpen] = useState(false);
  const shown = open ?? ownOpen;
  const descriptionId = useId();

  function setShown(next: boolean) {
    setOwnOpen(next);
    onOpenChange?.(next);
  }

  return (
    <AlertDialog open={shown} onOpenChange={setShown}>
      {trigger !== undefined && <AlertDialogTrigger render={trigger} />}

      <AlertDialogContent
        finalFocus={finalFocus}
        {...(confirmDescription !== undefined && { 'aria-describedby': `${descriptionId} ${confirmDescription}` })}
        className={cn('data-[size=default]:max-w-[calc(100%-2rem)]', contentClassName)}
      >
        <AlertDialogHeader className='place-items-start text-left'>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription id={descriptionId}>{description}</AlertDialogDescription>
        </AlertDialogHeader>

        {children}

        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? 'destructive' : 'default'}
            disabled={confirmDisabled}
            aria-describedby={confirmDescription}
            onClick={() => {
              setShown(false);
              onConfirm();
            }}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
