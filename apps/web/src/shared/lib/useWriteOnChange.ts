import { useEffect, useRef, type RefObject } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

import { isTextEntryFocused } from './focus';

/** Everything but the dirty baseline stays; `reset` merges the form `resetOptions` in, so `keepDirtyValues` is off here. */
const REBASE = {
  keepDirtyValues: false,
  keepValues: true,
  keepErrors: true,
  keepTouched: true,
  keepIsSubmitted: true,
  keepSubmitCount: true,
} as const;

/**
 * Writes valid form edits immediately without a Save button, deferring emptied-key removals
 * until blur or unmount (unless `isReplaced()` is true) so retyping preserves JSON key order.
 * Rebases the form baseline on blur once all writes succeed; attach the returned ref to `<form>`.
 */
export function useWriteOnChange<TValues extends FieldValues, TContext, TOutput>(
  form: UseFormReturn<TValues, TContext, TOutput>,
  write: (output: TOutput, withRemovals: boolean) => boolean,
  isReplaced: () => boolean,
  enabled = true
): RefObject<HTMLFormElement | null> {
  const formRef = useRef<HTMLFormElement>(null);
  const latest = useRef({ write, isReplaced });

  useEffect(function rememberLatestWrite() {
    latest.current = { write, isReplaced };
  });

  useEffect(
    function writeOnChange() {
      if (!enabled) return;

      let held = false;
      let pending = 0;
      let accepted = true;
      const submit = form.handleSubmit.bind(form);

      async function writeForm(withRemovals: boolean) {
        pending += 1;
        accepted = false;

        try {
          await submit((output) => {
            held = latest.current.write(output, withRemovals);
            accepted = true;
          })();
        } finally {
          pending -= 1;
        }
      }

      // A reset from `values` sets untouched fields with `setValue`: only a
      // user change is written, or the half-reset form would overwrite an
      // edit that came from outside.
      const subscription = form.watch(function writeUserChange(_values, { type }) {
        if (type === 'change') {
          void writeForm(!isTextEntryFocused());
        }
      });

      const element = formRef.current;

      // An unconditional write here would resolve after the next change and
      // take it along.
      async function writeHeldBack(event: FocusEvent) {
        if (held) {
          await writeForm(true);
        }

        const stays = event.relatedTarget instanceof Node && element?.contains(event.relatedTarget) === true;

        if (!stays && pending === 0 && accepted && !held) {
          form.reset(form.getValues(), REBASE);
        }
      }

      function onFocusOut(event: FocusEvent) {
        void writeHeldBack(event);
      }

      element?.addEventListener('focusout', onFocusOut);

      return function stopWritingOnChange() {
        subscription.unsubscribe();
        element?.removeEventListener('focusout', onFocusOut);

        if (held && !latest.current.isReplaced()) {
          void writeForm(true);
        }
      };
    },
    [enabled, form]
  );

  return formRef;
}
