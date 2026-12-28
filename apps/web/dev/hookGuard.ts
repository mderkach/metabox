export const DEV_PROBE = {
  Scan: 'scan',
  ReactMcp: 'react-mcp',
  RenderProbe: 'render-probe',
} as const;

export type DevProbeKind = (typeof DEV_PROBE)[keyof typeof DEV_PROBE];

export interface DevToolsHookCandidate {
  renderers?: Map<number, unknown>;
  _instrumentationSource?: string;
}

export interface ProbeGlobalSlot {
  __REACT_DEVTOOLS_GLOBAL_HOOK__?: DevToolsHookCandidate;
  __metaboxActiveDevProbe?: DevProbeKind;
  __metaboxScan?: unknown;
  __metaboxReactMcp?: unknown;
  __metaboxRenderProbe?: unknown;
}

declare global {
  var __metaboxActiveDevProbe: DevProbeKind | undefined;
}

const HOOK_KEY = '__REACT_DEVTOOLS_GLOBAL_HOOK__';

function detectInstalledProbe(target: ProbeGlobalSlot): string | null {
  if (target.__metaboxActiveDevProbe !== undefined) {
    return target.__metaboxActiveDevProbe;
  }
  if (target.__metaboxScan !== undefined) {
    return DEV_PROBE.Scan;
  }
  if (target.__metaboxReactMcp !== undefined) {
    return DEV_PROBE.ReactMcp;
  }
  if (target.__metaboxRenderProbe !== undefined) {
    return DEV_PROBE.RenderProbe;
  }
  return null;
}

/**
 * Verifies that no other React DevTools hook or Metabox probe has claimed the page
 * before the requested dev-only probe installs its hook.
 */
export function assertDevProbeHookSlot(kind: DevProbeKind, target: ProbeGlobalSlot = globalThis): void {
  const active = detectInstalledProbe(target);
  if (active !== null) {
    throw new Error(`[DEV PROBE] Cannot start ${kind}: ${active} is already active on this page.`);
  }

  const descriptor = Object.getOwnPropertyDescriptor(target, HOOK_KEY);
  const existing = target.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  if (existing !== undefined) {
    if (existing.renderers instanceof Map && existing.renderers.size > 0) {
      throw new Error(`[DEV PROBE] Cannot start ${kind}: React initialized a renderer before the probe ran.`);
    }
    if (descriptor?.configurable === false) {
      throw new Error(`[DEV PROBE] Cannot start ${kind}: ${HOOK_KEY} is already locked as non-configurable.`);
    }
    if (typeof existing._instrumentationSource === 'string' && existing._instrumentationSource !== '') {
      throw new Error(
        `[DEV PROBE] Cannot start ${kind}: ${HOOK_KEY} is already owned by ${existing._instrumentationSource}.`
      );
    }
    throw new Error(
      `[DEV PROBE] Cannot start ${kind}: an existing ${HOOK_KEY} (such as a browser extension) is already present.`
    );
  }

  target.__metaboxActiveDevProbe = kind;
}
