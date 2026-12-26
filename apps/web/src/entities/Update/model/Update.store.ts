import { createReactSelectors, stateCreator } from '@shared/lib/state';

const CHAIN_STORAGE_KEY = 'metabox:update-chain-panel';

function readPersistedChain(): boolean {
  try {
    return sessionStorage.getItem(CHAIN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writePersistedChain(value: boolean): void {
  try {
    if (value) {
      sessionStorage.setItem(CHAIN_STORAGE_KEY, '1');
    } else {
      sessionStorage.removeItem(CHAIN_STORAGE_KEY);
    }
  } catch {
    // Storage may be unavailable in private browsing or tests.
  }
}

export interface UpdateChainState {
  /** When true, confirming an active core Apply immediately starts `POST /api/updates/panel`. */
  chainPanelAfterCore: boolean;
  setChainPanelAfterCore: (value: boolean) => void;
}

export const UpdateChainStore = stateCreator<UpdateChainState>(
  (set) => ({
    chainPanelAfterCore: readPersistedChain(),
    setChainPanelAfterCore: (value) => {
      writePersistedChain(value);
      set({ chainPanelAfterCore: value });
    },
  }),
  'UpdateChain'
);

export const UpdateChainSelectors = createReactSelectors(UpdateChainStore);
