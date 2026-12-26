import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { APPLY_PHASE } from '@entities/Daemon';
import { UPDATE_SYSTEM_NS, UpdateSystemCoreBar, useCoreUpdateFlow } from '@features/Update/UpdateSystem';

/**
 * Core package update confirmation bar across every screen, above the apply
 * bar: the operator can check connections on another screen during the
 * confirmation window.
 */
export function CoreUpdateLayer({ bottom, onSpaceChange }: { bottom: number; onSpaceChange: (space: number) => void }) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const core = useCoreUpdateFlow();
  const ref = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const confirming = useRef<string | null>(null);
  const focusedConfirm = useRef<string | null>(null);

  useEffect(
    function focusCoreConfirmWindow() {
      const tx = core.transaction;
      if (tx?.phase !== APPLY_PHASE.AwaitingConfirm || focusedConfirm.current === tx.id) return;
      const layer = ref.current;
      if (layer === null) return;
      focusedConfirm.current = tx.id;
      if (!layer.contains(document.activeElement)) {
        previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        layer.focus();
      }
    },
    [core.transaction]
  );

  useEffect(
    function restoreCoreConfirmFocus() {
      if (core.transaction?.id !== confirming.current || core.transaction.phase !== APPLY_PHASE.Confirmed) return;
      confirming.current = null;
      if (document.activeElement === document.body && previousFocus.current?.isConnected === true) {
        previousFocus.current.focus();
      }
    },
    [core.transaction]
  );

  useEffect(
    function reportCoreUpdateLayerSpace() {
      const layer = ref.current;
      const parent = layer?.parentElement;

      if (layer === null || !(parent instanceof HTMLElement)) {
        return;
      }

      const observer = new ResizeObserver(function measureCoreUpdateLayer() {
        onSpaceChange(layer.offsetHeight === 0 ? 0 : parent.clientHeight - layer.offsetTop);
      });

      observer.observe(layer);

      return function stopMeasuringCoreUpdateLayer() {
        observer.disconnect();
        onSpaceChange(0);
      };
    },
    [bottom, onSpaceChange]
  );

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role='region'
      aria-label={t('coreBar.label')}
      onFocusCapture={(event) => {
        const from = event.relatedTarget;
        if (from instanceof HTMLElement && event.currentTarget.contains(from)) return;
        previousFocus.current = from instanceof HTMLElement ? from : null;
      }}
      style={{ bottom: bottom > 0 ? bottom : undefined }}
      className='absolute inset-x-3 bottom-3 z-10 mx-auto max-h-[45dvh] max-w-4xl overflow-y-auto rounded-xl bg-popover px-4 py-2.5 text-popover-foreground shadow-lg ring-1 ring-foreground/10 [view-transition-name:core-update-bar] empty:hidden focus:outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
    >
      <UpdateSystemCoreBar
        transaction={core.transaction}
        isConfirming={core.isConfirming}
        chainedPanel={core.chainedPanel}
        onConfirm={() => {
          confirming.current = core.transaction?.id ?? null;
          core.confirm();
        }}
      />
    </div>
  );
}
