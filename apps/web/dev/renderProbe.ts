import { assertDevProbeHookSlot, DEV_PROBE } from './hookGuard.ts';
import {
  installRenderProbe,
  type BoundarySpec,
  type DraftSnapshot,
  type ProbeTargetGlobal,
  type ProbeWindowResult,
} from './renderProbeCore.ts';

assertDevProbeHookSlot(DEV_PROBE.RenderProbe);

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- browser window conforms to ProbeTargetGlobal.
const controller = installRenderProbe(window as unknown as ProbeTargetGlobal);
let draftStoreReady = false;

async function connectDraftStore(): Promise<void> {
  if (draftStoreReady) {
    return;
  }
  const { ConfigDocumentStore, selectListChanges } = await import('@entities/Config');
  const toSnapshot = (state: {
    applied: string | null;
    draft: string | null;
    appliedLists: Record<string, string> | null;
    listsDraft: Record<string, string | null>;
    revision: number;
  }): DraftSnapshot => {
    const listChanges = selectListChanges(state);
    return {
      hasTextDraft: state.draft !== null && state.draft !== state.applied,
      listDraftCount: Object.keys(listChanges.put).length + listChanges.remove.length,
      revision: state.revision,
    };
  };

  controller.setDraftStore({
    read: () => toSnapshot(ConfigDocumentStore.getState()),
    subscribe: (listener) =>
      ConfigDocumentStore.subscribe((next, previous) => {
        if (
          next.draft === previous.draft &&
          next.listsDraft === previous.listsDraft &&
          next.revision === previous.revision
        ) {
          return;
        }
        listener(toSnapshot(next), toSnapshot(previous));
      }),
  });
  draftStoreReady = true;
}

export interface BrowserRenderProbe {
  recordCall: (component: string, file: string) => void;
  prepare: () => Promise<void>;
  readDraftDirty: () => Promise<boolean>;
  startWindow: () => Promise<void>;
  stopWindow: (boundaries?: readonly BoundarySpec[]) => ProbeWindowResult;
  getEnvironment: () => ProbeWindowResult['environment'];
}

const browserProbe: BrowserRenderProbe = {
  recordCall: controller.recordCall,
  prepare: connectDraftStore,
  async readDraftDirty() {
    await connectDraftStore();
    const { ConfigDocumentStore, selectConfigDirty } = await import('@entities/Config');
    return selectConfigDirty(ConfigDocumentStore.getState());
  },
  async startWindow() {
    await connectDraftStore();
    controller.startWindow();
  },
  stopWindow: controller.stopWindow,
  getEnvironment: controller.getEnvironment,
};

Object.assign(window, { __metaboxRenderProbe: browserProbe });
