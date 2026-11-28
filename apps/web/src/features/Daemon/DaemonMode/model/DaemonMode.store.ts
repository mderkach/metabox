import { createReactSelectors, stateCreator } from '@shared/lib/state';

interface DaemonModeLocalState {
  switchedMode: string | null;
  switchedAt: number | null;
  markSwitched: (mode: string, at?: number) => void;
  clearSwitched: () => void;
}

const DaemonModeStateProto = stateCreator<DaemonModeLocalState>(
  (set) => ({
    switchedMode: null,
    switchedAt: null,
    markSwitched: (mode, at = Date.now()) => {
      set({ switchedMode: mode, switchedAt: at });
    },
    clearSwitched: () => {
      set({ switchedMode: null, switchedAt: null });
    },
  }),
  'DaemonMode'
);

export const DaemonModeState = createReactSelectors(DaemonModeStateProto);
export const DaemonModeStore = DaemonModeStateProto;

let activeModeTrigger: HTMLButtonElement | null = null;

/** Registers the active mode switch trigger so the shell banner can restore focus to it on the current screen. */
export function registerModeTrigger(element: HTMLButtonElement): void {
  activeModeTrigger = element;
}

/** Releases the registered mode switch trigger only if it is still the active one. */
export function unregisterModeTrigger(element: HTMLButtonElement): void {
  if (activeModeTrigger === element) {
    activeModeTrigger = null;
  }
}

/** Moves focus to the active mode switch trigger when it is mounted on screen. */
export function focusModeTrigger(): boolean {
  if (activeModeTrigger?.isConnected === true) {
    activeModeTrigger.focus();

    return true;
  }

  return false;
}
