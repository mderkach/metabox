const PERFORMED_WORK_FLAG = 1;
const STRICT_MODE_MASK = 24;
const STRICT_MODE_MULTIPLIER = 2;
const SINGLE_PASS_MULTIPLIER = 1;

const FUNCTION_COMPONENT_TAG = 0;
const CLASS_COMPONENT_TAG = 1;
const FORWARD_REF_TAG = 11;
const SIMPLE_MEMO_COMPONENT_TAG = 15;

const COMPOSITE_TAGS = new Set([
  FUNCTION_COMPONENT_TAG,
  CLASS_COMPONENT_TAG,
  FORWARD_REF_TAG,
  SIMPLE_MEMO_COMPONENT_TAG,
]);

export type StrictModeCallMultiplier = typeof SINGLE_PASS_MULTIPLIER | typeof STRICT_MODE_MULTIPLIER;

interface ReactFiberNode {
  tag: number;
  type: unknown;
  elementType?: unknown;
  flags?: number;
  effectTag?: number;
  mode?: number;
  alternate: ReactFiberNode | null;
  child: ReactFiberNode | null;
  sibling: ReactFiberNode | null;
}

interface ReactFiberRoot {
  current: ReactFiberNode | null;
}

interface ReactRendererLike {
  bundleType?: number;
  version?: string;
  reconcilerVersion?: string;
}

interface ReactDevToolsHook {
  renderers: Map<number, ReactRendererLike>;
  supportsFiber: boolean;
  supportsFlight: boolean;
  hasUnsupportedRendererAttached: boolean;
  checkDCE: () => void;
  getFiberRoots: (rendererID: number) => Set<ReactFiberRoot>;
  inject: (renderer: ReactRendererLike) => number;
  on: () => void;
  off: () => void;
  sub: () => () => void;
  emit: () => void;
  onCommitFiberRoot: (rendererID: number, root: ReactFiberRoot, priorityLevel?: number) => void;
  onCommitFiberUnmount: () => void;
  onPostCommitFiberRoot: (rendererID: number, root: ReactFiberRoot) => void;
}

export interface ProbeNodeLike {
  readonly nodeType: number;
  readonly parentElement?: ProbeElementLike | null;
}

export interface ProbeElementLike extends ProbeNodeLike {
  readonly tagName: string;
  readonly id: string;
  readonly textContent: string | null;
  getAttribute: (name: string) => string | null;
  closest: (selector: string) => ProbeElementLike | null;
  contains: (other: ProbeNodeLike | null) => boolean;
}

export interface ProbeFocusEventLike {
  readonly target: unknown;
  readonly relatedTarget?: unknown;
}

export interface ProbeMutationRecordLike {
  readonly type: string;
  readonly target: ProbeNodeLike;
  readonly addedNodes: { readonly length: number; readonly [index: number]: ProbeNodeLike | undefined };
  readonly removedNodes: { readonly length: number; readonly [index: number]: ProbeNodeLike | undefined };
}

export interface ProbeMutationObserverLike {
  observe: (
    target: ProbeNodeLike,
    options: { subtree: boolean; childList: boolean; attributes: boolean; characterData: boolean }
  ) => void;
  disconnect: () => void;
  takeRecords: () => readonly ProbeMutationRecordLike[];
}

export type ProbeMutationObserverConstructor = new (
  callback: (records: readonly ProbeMutationRecordLike[]) => void
) => ProbeMutationObserverLike;

export interface ProbeDocumentLike {
  readonly body: ProbeElementLike | null;
  readonly activeElement?: unknown;
  getElementById: (id: string) => ProbeElementLike | null;
  querySelector: (selector: string) => ProbeElementLike | null;
  addEventListener: (type: string, listener: (event: ProbeFocusEventLike) => void, capture?: boolean) => void;
  removeEventListener: (type: string, listener: (event: ProbeFocusEventLike) => void, capture?: boolean) => void;
}

export interface DraftSnapshot {
  readonly hasTextDraft: boolean;
  readonly listDraftCount: number;
  readonly revision: number;
}

export interface DraftStoreAdapter {
  read: () => DraftSnapshot;
  subscribe: (listener: (next: DraftSnapshot, previous: DraftSnapshot) => void) => () => void;
}

export type DraftTransitionStep =
  | 'clean->dirty'
  | 'dirty->dirty'
  | 'dirty->clean'
  | 'lists-changed'
  | 'revision-incremented';

export interface FocusEndpoint {
  readonly role: string;
  readonly name: string;
  readonly insideForm: boolean;
  readonly inPortal: boolean;
}

export interface FocusTransitionRecord {
  readonly from: FocusEndpoint | null;
  readonly to: FocusEndpoint | null;
  readonly leftFormToPortal: boolean;
}

export interface ComponentCallRecord {
  readonly component: string;
  readonly file: string;
  readonly rawCalls: number;
  readonly normalizedPasses: number;
}

export interface ComponentCommitRecord {
  readonly component: string;
  readonly committedRenders: number;
  readonly uniqueInstances: number;
}

export interface BoundarySpec {
  readonly component: string;
  readonly maxRenderPasses?: number;
  readonly maxUniqueInstances?: number;
  readonly enforce?: boolean;
}

export interface BoundaryEvaluation {
  readonly component: string;
  readonly allowedPasses: number;
  readonly allowedInstances: number;
  readonly rawCalls: number;
  readonly normalizedPasses: number;
  readonly committedRenders: number;
  readonly uniqueInstances: number;
  readonly exceededCalls: boolean;
  readonly exceededCommits: boolean;
  readonly confirmedBySecondSignal: boolean;
  readonly enforce: boolean;
}

export interface UnexpectedComponentCall {
  readonly component: string;
  readonly rawCalls: number;
  readonly normalizedPasses: number;
  readonly committedRenders: number;
  readonly uniqueInstances: number;
  readonly confirmedBySecondSignal: boolean;
  readonly enforce: boolean;
}

export interface ProbeEnvironment {
  readonly reactBuild: 'development' | 'production';
  readonly strictMode: boolean;
  readonly strictModeCallMultiplier: StrictModeCallMultiplier;
  readonly profilerOverheadActive: true;
  readonly validForLatencyBudget: false;
}

export interface ProbeWindowResult {
  readonly environment: ProbeEnvironment;
  readonly focusTransitions: readonly FocusTransitionRecord[];
  readonly leftFormToPortal: boolean;
  readonly draftTransitions: {
    readonly beforeDirty: boolean;
    readonly afterDirty: boolean;
    readonly writeCount: number;
    readonly revisionDelta: number;
    readonly steps: readonly DraftTransitionStep[];
  };
  readonly signals: {
    readonly functionCalls: {
      readonly totalRawCalls: number;
      readonly totalNormalizedPasses: number;
      readonly distinctComponents: number;
      readonly components: readonly ComponentCallRecord[];
    };
    readonly commits: {
      readonly commitCount: number;
      readonly totalCommittedFibers: number;
      readonly distinctComponents: number;
      readonly components: readonly ComponentCommitRecord[];
    };
    readonly domChanges: {
      readonly mutationRecords: number;
      readonly addedElements: number;
      readonly removedElements: number;
      readonly textMutations: number;
      readonly attributeMutations: number;
      readonly distinctTargets: number;
      readonly portalMutations: number;
    };
  };
  readonly boundaries: readonly BoundaryEvaluation[];
  readonly unexpectedCalls: readonly UnexpectedComponentCall[];
}

export interface RenderProbeController {
  recordCall: (component: string, file: string) => void;
  setDraftStore: (store: DraftStoreAdapter) => void;
  startWindow: () => void;
  stopWindow: (boundaries?: readonly BoundarySpec[]) => ProbeWindowResult;
  isWindowActive: () => boolean;
  getEnvironment: () => ProbeEnvironment;
}

export interface ProbeTargetGlobal {
  __REACT_DEVTOOLS_GLOBAL_HOOK__?: ReactDevToolsHook;
  document?: ProbeDocumentLike;
  MutationObserver?: ProbeMutationObserverConstructor;
}

const ELEMENT_NODE = 1;
const MAX_LABEL_CHARS = 80;

function isProbeElement(value: unknown): value is ProbeElementLike {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  if (!('nodeType' in value) || value.nodeType !== ELEMENT_NODE) {
    return false;
  }
  if (!('tagName' in value) || typeof value.tagName !== 'string') {
    return false;
  }
  return 'getAttribute' in value && typeof value.getAttribute === 'function';
}

function resolveFunctionName(candidate: unknown): string | null {
  if (typeof candidate === 'function') {
    const fn = candidate as { displayName?: unknown; name?: unknown };
    if (typeof fn.displayName === 'string' && fn.displayName !== '') {
      return fn.displayName;
    }
    if (typeof fn.name === 'string' && fn.name !== '') {
      return fn.name;
    }
    return null;
  }
  if (typeof candidate === 'object' && candidate !== null) {
    const wrapper = candidate as { displayName?: unknown; type?: unknown; render?: unknown };
    if (typeof wrapper.displayName === 'string' && wrapper.displayName !== '') {
      return wrapper.displayName;
    }
    if (wrapper.render !== undefined) {
      return resolveFunctionName(wrapper.render);
    }
    if (wrapper.type !== undefined) {
      return resolveFunctionName(wrapper.type);
    }
  }
  return null;
}

function getCompositeComponentName(fiber: ReactFiberNode): string | null {
  if (!COMPOSITE_TAGS.has(fiber.tag)) {
    return null;
  }
  return resolveFunctionName(fiber.type) ?? resolveFunctionName(fiber.elementType);
}

function didCompositeFiberPerformWork(fiber: ReactFiberNode): boolean {
  if (fiber.alternate === null) {
    return true;
  }
  const flags = fiber.flags ?? fiber.effectTag ?? 0;
  return (flags & PERFORMED_WORK_FLAG) === PERFORMED_WORK_FLAG;
}

function snapshotTreeFibers(rootFiber: ReactFiberNode | null): {
  fibers: WeakSet<ReactFiberNode>;
  strictMode: boolean;
} {
  const fibers = new WeakSet<ReactFiberNode>();
  let strictMode = false;
  if (rootFiber === null) {
    return { fibers, strictMode };
  }

  const stack: ReactFiberNode[] = [rootFiber];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) {
      continue;
    }
    fibers.add(node);
    if (((node.mode ?? 0) & STRICT_MODE_MASK) !== 0) {
      strictMode = true;
    }
    if (node.sibling !== null) {
      stack.push(node.sibling);
    }
    if (node.child !== null) {
      stack.push(node.child);
    }
  }

  return { fibers, strictMode };
}

function normalizeWhitespace(value: string): string {
  return value.replaceAll(/\s+/g, ' ').trim().slice(0, MAX_LABEL_CHARS);
}

function inferRole(element: ProbeElementLike): string {
  const explicit = element.getAttribute('role');
  if (explicit !== null && explicit !== '') {
    return explicit;
  }

  const tag = element.tagName.toUpperCase();
  switch (tag) {
    case 'BUTTON':
      return 'button';
    case 'TEXTAREA':
      return 'textbox';
    case 'SELECT':
      return 'combobox';
    case 'A':
      return element.getAttribute('href') !== null ? 'link' : 'generic';
    case 'INPUT': {
      const inputType = (element.getAttribute('type') ?? 'text').toLowerCase();
      if (inputType === 'checkbox') return 'checkbox';
      if (inputType === 'radio') return 'radio';
      if (inputType === 'search') return 'searchbox';
      return 'textbox';
    }
    default:
      return tag.toLowerCase();
  }
}

function escapeCssAttributeValue(raw: string): string {
  return raw.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

/**
 * Reads only static accessible labels (never `.value` or raw JSON editor content) so
 * focus diagnostics cannot leak secrets, credentials or draft text.
 */
function readSanitizedAccessibleName(element: ProbeElementLike, doc: ProbeDocumentLike): string {
  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel !== null && ariaLabel.trim() !== '') {
    return normalizeWhitespace(ariaLabel);
  }

  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy !== null && labelledBy.trim() !== '') {
    const parts = labelledBy
      .trim()
      .split(/\s+/)
      .map((id) => doc.getElementById(id)?.textContent ?? '')
      .filter((part) => part.trim() !== '');
    if (parts.length > 0) {
      return normalizeWhitespace(parts.join(' '));
    }
  }

  if (element.id !== '') {
    const label = doc.querySelector(`label[for="${escapeCssAttributeValue(element.id)}"]`);
    if (label?.textContent !== null && label?.textContent !== undefined && label.textContent.trim() !== '') {
      return normalizeWhitespace(label.textContent);
    }
  }

  const tag = element.tagName.toUpperCase();
  if (tag === 'BUTTON' || tag === 'A') {
    const text = element.textContent ?? '';
    if (text.trim() !== '') {
      return normalizeWhitespace(text);
    }
  }

  return '';
}

function describeFocusEndpoint(candidate: unknown, doc: ProbeDocumentLike): FocusEndpoint | null {
  if (!isProbeElement(candidate)) {
    return null;
  }
  if (candidate === doc.body || candidate.tagName.toUpperCase() === 'HTML') {
    return null;
  }
  const appRoot = doc.getElementById('root');
  const inPortal = appRoot !== null && !appRoot.contains(candidate);
  return {
    role: inferRole(candidate),
    name: readSanitizedAccessibleName(candidate, doc),
    insideForm: candidate.closest('form') !== null,
    inPortal,
  };
}

function isDirtySnapshot(snapshot: DraftSnapshot): boolean {
  return snapshot.hasTextDraft || snapshot.listDraftCount > 0;
}

export function evaluateBoundaries(
  calls: readonly ComponentCallRecord[],
  commits: readonly ComponentCommitRecord[],
  specs: readonly BoundarySpec[]
): {
  boundaries: BoundaryEvaluation[];
  unexpectedCalls: UnexpectedComponentCall[];
} {
  const callsByName = new Map<string, { rawCalls: number; normalizedPasses: number }>();
  for (const record of calls) {
    const current = callsByName.get(record.component) ?? { rawCalls: 0, normalizedPasses: 0 };
    current.rawCalls += record.rawCalls;
    current.normalizedPasses += record.normalizedPasses;
    callsByName.set(record.component, current);
  }

  const commitsByName = new Map<string, ComponentCommitRecord>();
  for (const record of commits) {
    commitsByName.set(record.component, record);
  }

  const boundaries: BoundaryEvaluation[] = [];
  const unexpectedCalls: UnexpectedComponentCall[] = [];

  for (const spec of specs) {
    const allowedPasses = spec.maxRenderPasses ?? 0;
    const allowedInstances = spec.maxUniqueInstances ?? allowedPasses;
    const enforce = spec.enforce === true;
    const callStat = callsByName.get(spec.component) ?? { rawCalls: 0, normalizedPasses: 0 };
    const commitStat = commitsByName.get(spec.component) ?? {
      component: spec.component,
      committedRenders: 0,
      uniqueInstances: 0,
    };

    const exceededCalls = callStat.normalizedPasses > allowedPasses;
    const exceededCommits =
      commitStat.committedRenders > allowedPasses || commitStat.uniqueInstances > allowedInstances;
    const confirmedBySecondSignal = exceededCalls && exceededCommits;

    boundaries.push({
      component: spec.component,
      allowedPasses,
      allowedInstances,
      rawCalls: callStat.rawCalls,
      normalizedPasses: callStat.normalizedPasses,
      committedRenders: commitStat.committedRenders,
      uniqueInstances: commitStat.uniqueInstances,
      exceededCalls,
      exceededCommits,
      confirmedBySecondSignal,
      enforce,
    });

    if (exceededCalls || exceededCommits) {
      unexpectedCalls.push({
        component: spec.component,
        rawCalls: callStat.rawCalls,
        normalizedPasses: callStat.normalizedPasses,
        committedRenders: commitStat.committedRenders,
        uniqueInstances: commitStat.uniqueInstances,
        confirmedBySecondSignal,
        enforce,
      });
    }
  }

  return { boundaries, unexpectedCalls };
}

export function assertEnforcedBoundaries(label: string, result: ProbeWindowResult): void {
  const violations = result.boundaries.filter(
    (boundary) => boundary.enforce && (boundary.exceededCalls || boundary.exceededCommits)
  );
  if (violations.length === 0) {
    return;
  }

  const details = violations
    .map(
      (violation) =>
        `${violation.component} (rawCalls=${String(violation.rawCalls)}, passes=${String(violation.normalizedPasses)}/${String(violation.allowedPasses)}, commits=${String(violation.committedRenders)}, instances=${String(violation.uniqueInstances)}/${String(violation.allowedInstances)}, secondSignal=${String(violation.confirmedBySecondSignal)})`
    )
    .join('; ');
  throw new Error(`[RENDER SCOPE] ${label}: unexpected boundary render in ${details}`);
}

/**
 * Verifies that direct component instrumentation is live when an action caused React commits;
 * prevents silent false passes if the Vite call-counter transform is disabled or bypassed.
 */
export function assertInstrumentationAlive(label: string, result: ProbeWindowResult): void {
  if (result.signals.commits.commitCount > 0 && result.signals.functionCalls.totalRawCalls === 0) {
    throw new Error(
      `[RENDER PROBE] ${label}: recorded ${String(result.signals.commits.commitCount)} React commit(s) but 0 direct component calls; verify METABOX_RENDER_PROBE transform is active.`
    );
  }
}

const FORBIDDEN_PATTERNS: readonly { readonly name: string; readonly pattern: RegExp }[] = [
  { name: 'redacted-placeholder', pattern: /\bREDACTED\b/ },
  { name: 'bearer-token', pattern: /\bBearer\s+[A-Za-z0-9._~+/-]+/i },
  { name: 'uuid-credential', pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i },
  { name: 'raw-config-json-key', pattern: /"(?:outbounds|inbounds|public_key|short_id|private_key|password)"\s*:/ },
];

export function assertSanitizedDiagnostics(payload: unknown, extraCanaries: readonly string[] = []): void {
  const serialized = JSON.stringify(payload);
  for (const { name, pattern } of FORBIDDEN_PATTERNS) {
    if (pattern.test(serialized)) {
      throw new Error(`[RENDER PROBE] Unsanitized ${name} detected in diagnostic output.`);
    }
  }
  for (const canary of extraCanaries) {
    if (canary !== '' && serialized.includes(canary)) {
      throw new Error('[RENDER PROBE] Canary secret or config value leaked into diagnostic output.');
    }
  }
}

/**
 * Installs a React DevTools hook before React mounts and combines direct function-call
 * counters, commit-scoped fiber work (skipping uncloned bailed-out subtrees) and DOM mutations.
 */
export function installRenderProbe(target: ProbeTargetGlobal): RenderProbeController {
  const fiberRoots = new Map<number, Set<ReactFiberRoot>>();
  const renderers = new Map<number, ReactRendererLike>();
  const previousCommittedFibers = new WeakMap<ReactFiberRoot, WeakSet<ReactFiberNode>>();
  const fiberInstanceIds = new WeakMap<ReactFiberNode, number>();
  let nextRendererId = 0;
  let nextInstanceId = 1;
  let reactBuild: 'development' | 'production' = 'production';
  let strictModeDetected = false;

  let active = false;
  const callCounts = new Map<string, { component: string; file: string; rawCalls: number }>();
  const commitCounts = new Map<string, { committedRenders: number; instances: Set<number> }>();
  let commitCount = 0;

  let mutationObserver: ProbeMutationObserverLike | null = null;
  let mutationRecords = 0;
  let addedElements = 0;
  let removedElements = 0;
  let textMutations = 0;
  let attributeMutations = 0;
  let portalMutations = 0;
  const mutatedTargets = new Set<ProbeNodeLike>();

  const focusTransitions: FocusTransitionRecord[] = [];
  let pendingFocusFrom: FocusEndpoint | null = null;
  let pendingFocusSourceForm: ProbeElementLike | null = null;

  let draftStore: DraftStoreAdapter | null = null;
  let unsubscribeDraft: (() => void) | null = null;
  let draftBeforeDirty = false;
  let draftBeforeRevision = 0;
  let draftWriteCount = 0;
  const draftSteps: DraftTransitionStep[] = [];

  function getInstanceId(fiber: ReactFiberNode): number {
    const direct = fiberInstanceIds.get(fiber);
    if (direct !== undefined) {
      return direct;
    }
    if (fiber.alternate !== null) {
      const fromAlternate = fiberInstanceIds.get(fiber.alternate);
      if (fromAlternate !== undefined) {
        fiberInstanceIds.set(fiber, fromAlternate);
        return fromAlternate;
      }
    }
    const assigned = nextInstanceId;
    nextInstanceId += 1;
    fiberInstanceIds.set(fiber, assigned);
    if (fiber.alternate !== null) {
      fiberInstanceIds.set(fiber.alternate, assigned);
    }
    return assigned;
  }

  function walkCommittedWork(fiber: ReactFiberNode | null, previousSet: WeakSet<ReactFiberNode> | undefined): void {
    if (fiber === null) {
      return;
    }

    const stack: ReactFiberNode[] = [fiber];
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) {
        continue;
      }

      if (current.sibling !== null) {
        stack.push(current.sibling);
      }

      // When a parent bails out without cloning children, the exact fiber object from the
      // previous committed tree is reused; skipping it prevents counting stale PerformedWork flags.
      if (previousSet?.has(current) === true) {
        continue;
      }

      const name = getCompositeComponentName(current);
      if (name !== null && didCompositeFiberPerformWork(current)) {
        const stat = commitCounts.get(name) ?? { committedRenders: 0, instances: new Set<number>() };
        stat.committedRenders += 1;
        stat.instances.add(getInstanceId(current));
        commitCounts.set(name, stat);
      }

      if (current.child !== null) {
        stack.push(current.child);
      }
    }
  }

  function handleCommit(rendererID: number, root: ReactFiberRoot): void {
    let roots = fiberRoots.get(rendererID);
    if (roots === undefined) {
      roots = new Set<ReactFiberRoot>();
      fiberRoots.set(rendererID, roots);
    }
    if (root.current !== null) {
      roots.add(root);
    }

    const previousSet = previousCommittedFibers.get(root);
    if (active && root.current !== null) {
      commitCount += 1;
      walkCommittedWork(root.current, previousSet);
    }

    const snapshot = snapshotTreeFibers(root.current);
    previousCommittedFibers.set(root, snapshot.fibers);
    if (snapshot.strictMode) {
      strictModeDetected = true;
    }
  }

  const hook: ReactDevToolsHook = {
    renderers,
    supportsFiber: true,
    supportsFlight: true,
    hasUnsupportedRendererAttached: false,
    checkDCE() {},
    getFiberRoots(rendererID: number) {
      let roots = fiberRoots.get(rendererID);
      if (roots === undefined) {
        roots = new Set<ReactFiberRoot>();
        fiberRoots.set(rendererID, roots);
      }
      return roots;
    },
    inject(renderer: ReactRendererLike) {
      const id = nextRendererId;
      nextRendererId += 1;
      renderers.set(id, renderer);
      if (typeof renderer.bundleType === 'number' && renderer.bundleType > 0) {
        reactBuild = 'development';
      }
      return id;
    },
    on() {},
    off() {},
    sub() {
      return () => {};
    },
    emit() {},
    onCommitFiberRoot(rendererID: number, root: ReactFiberRoot) {
      handleCommit(rendererID, root);
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
  };

  target.__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook;

  function recordDomMutations(records: readonly ProbeMutationRecordLike[]): void {
    if (!active) {
      return;
    }
    const appRoot = target.document?.getElementById('root') ?? null;

    for (const record of records) {
      mutationRecords += 1;
      mutatedTargets.add(record.target);
      if (appRoot !== null && !appRoot.contains(record.target)) {
        portalMutations += 1;
      }

      if (record.type === 'childList') {
        for (let index = 0; index < record.addedNodes.length; index += 1) {
          if (record.addedNodes[index]?.nodeType === ELEMENT_NODE) {
            addedElements += 1;
          }
        }
        for (let index = 0; index < record.removedNodes.length; index += 1) {
          if (record.removedNodes[index]?.nodeType === ELEMENT_NODE) {
            removedElements += 1;
          }
        }
      } else if (record.type === 'characterData') {
        textMutations += 1;
      } else if (record.type === 'attributes') {
        attributeMutations += 1;
      }
    }
  }

  function onFocusOut(event: ProbeFocusEventLike): void {
    if (!active || target.document === undefined) {
      return;
    }
    const doc = target.document;
    pendingFocusFrom = describeFocusEndpoint(event.target, doc);
    pendingFocusSourceForm = isProbeElement(event.target) ? event.target.closest('form') : null;

    if (event.relatedTarget === null || event.relatedTarget === undefined) {
      return;
    }
    const to = describeFocusEndpoint(event.relatedTarget, doc);
    if (to === null && pendingFocusFrom === null) {
      return;
    }
    const leftFormToPortal =
      pendingFocusSourceForm !== null &&
      isProbeElement(event.relatedTarget) &&
      !pendingFocusSourceForm.contains(event.relatedTarget) &&
      to?.inPortal === true;
    focusTransitions.push({
      from: pendingFocusFrom,
      to,
      leftFormToPortal,
    });
    pendingFocusFrom = null;
    pendingFocusSourceForm = null;
  }

  function onFocusIn(event: ProbeFocusEventLike): void {
    if (!active || target.document === undefined) {
      return;
    }
    const doc = target.document;
    const to = describeFocusEndpoint(event.target, doc);
    if (pendingFocusFrom === null && to === null) {
      return;
    }
    if (
      focusTransitions.length > 0 &&
      pendingFocusFrom === null &&
      focusTransitions.at(-1)?.to?.role === to?.role &&
      focusTransitions.at(-1)?.to?.name === to?.name
    ) {
      return;
    }
    const leftFormToPortal =
      pendingFocusSourceForm !== null &&
      isProbeElement(event.target) &&
      !pendingFocusSourceForm.contains(event.target) &&
      to?.inPortal === true;
    focusTransitions.push({
      from: pendingFocusFrom,
      to,
      leftFormToPortal,
    });
    pendingFocusFrom = null;
    pendingFocusSourceForm = null;
  }

  function getEnvironment(): ProbeEnvironment {
    const strictModeCallMultiplier =
      reactBuild === 'development' && strictModeDetected ? STRICT_MODE_MULTIPLIER : SINGLE_PASS_MULTIPLIER;
    return {
      reactBuild,
      strictMode: strictModeDetected,
      strictModeCallMultiplier,
      profilerOverheadActive: true,
      validForLatencyBudget: false,
    };
  }

  function refreshAllRootSnapshots(): void {
    for (const roots of fiberRoots.values()) {
      for (const root of roots) {
        const snapshot = snapshotTreeFibers(root.current);
        previousCommittedFibers.set(root, snapshot.fibers);
        if (snapshot.strictMode) {
          strictModeDetected = true;
        }
      }
    }
  }

  function startWindow(): void {
    if (active) {
      throw new Error('[RENDER PROBE] Measurement window is already active.');
    }

    refreshAllRootSnapshots();
    callCounts.clear();
    commitCounts.clear();
    commitCount = 0;

    mutationRecords = 0;
    addedElements = 0;
    removedElements = 0;
    textMutations = 0;
    attributeMutations = 0;
    portalMutations = 0;
    mutatedTargets.clear();

    focusTransitions.length = 0;
    pendingFocusFrom = null;
    pendingFocusSourceForm = null;

    draftSteps.length = 0;
    draftWriteCount = 0;

    if (draftStore !== null) {
      const initial = draftStore.read();
      draftBeforeDirty = isDirtySnapshot(initial);
      draftBeforeRevision = initial.revision;
      unsubscribeDraft = draftStore.subscribe((next, previous) => {
        const prevDirty = isDirtySnapshot(previous);
        const nextDirty = isDirtySnapshot(next);
        if (!prevDirty && nextDirty) {
          draftWriteCount += 1;
          draftSteps.push('clean->dirty');
        } else if (prevDirty && !nextDirty) {
          draftWriteCount += 1;
          draftSteps.push('dirty->clean');
        } else if (next.hasTextDraft && previous.hasTextDraft) {
          draftWriteCount += 1;
          draftSteps.push('dirty->dirty');
        }
        if (next.listDraftCount !== previous.listDraftCount) {
          draftSteps.push('lists-changed');
        }
        if (next.revision !== previous.revision) {
          draftSteps.push('revision-incremented');
        }
      });
    } else {
      draftBeforeDirty = false;
      draftBeforeRevision = 0;
    }

    if (
      target.document?.body !== null &&
      target.document?.body !== undefined &&
      target.MutationObserver !== undefined
    ) {
      mutationObserver = new target.MutationObserver(recordDomMutations);
      mutationObserver.observe(target.document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
    }

    if (target.document !== undefined) {
      target.document.addEventListener('focusout', onFocusOut, true);
      target.document.addEventListener('focusin', onFocusIn, true);
    }

    active = true;
  }

  function stopWindow(boundarySpecs: readonly BoundarySpec[] = []): ProbeWindowResult {
    if (!active) {
      throw new Error('[RENDER PROBE] No active measurement window to stop.');
    }

    if (mutationObserver !== null) {
      recordDomMutations(mutationObserver.takeRecords());
      mutationObserver.disconnect();
      mutationObserver = null;
    }

    if (target.document !== undefined) {
      target.document.removeEventListener('focusout', onFocusOut, true);
      target.document.removeEventListener('focusin', onFocusIn, true);
    }

    let draftAfterDirty = draftBeforeDirty;
    let draftAfterRevision = draftBeforeRevision;
    if (unsubscribeDraft !== null) {
      unsubscribeDraft();
      unsubscribeDraft = null;
    }
    if (draftStore !== null) {
      const finalDraft = draftStore.read();
      draftAfterDirty = isDirtySnapshot(finalDraft);
      draftAfterRevision = finalDraft.revision;
    }

    active = false;

    const environment = getEnvironment();
    const multiplier = environment.strictModeCallMultiplier;

    const functionCallComponents: ComponentCallRecord[] = [...callCounts.values()]
      .map((entry) => ({
        component: entry.component,
        file: entry.file,
        rawCalls: entry.rawCalls,
        normalizedPasses: Math.ceil(entry.rawCalls / multiplier),
      }))
      .sort((first, second) => second.rawCalls - first.rawCalls || first.component.localeCompare(second.component));

    const totalRawCalls = functionCallComponents.reduce((sum, item) => sum + item.rawCalls, 0);
    const totalNormalizedPasses = functionCallComponents.reduce((sum, item) => sum + item.normalizedPasses, 0);

    const commitComponents: ComponentCommitRecord[] = [...commitCounts.entries()]
      .map(([component, stat]) => ({
        component,
        committedRenders: stat.committedRenders,
        uniqueInstances: stat.instances.size,
      }))
      .sort(
        (first, second) =>
          second.committedRenders - first.committedRenders || first.component.localeCompare(second.component)
      );

    const totalCommittedFibers = commitComponents.reduce((sum, item) => sum + item.committedRenders, 0);
    const { boundaries, unexpectedCalls } = evaluateBoundaries(functionCallComponents, commitComponents, boundarySpecs);

    return {
      environment,
      focusTransitions: [...focusTransitions],
      leftFormToPortal: focusTransitions.some((item) => item.leftFormToPortal),
      draftTransitions: {
        beforeDirty: draftBeforeDirty,
        afterDirty: draftAfterDirty,
        writeCount: draftWriteCount,
        revisionDelta: draftAfterRevision - draftBeforeRevision,
        steps: [...draftSteps],
      },
      signals: {
        functionCalls: {
          totalRawCalls,
          totalNormalizedPasses,
          distinctComponents: functionCallComponents.length,
          components: functionCallComponents,
        },
        commits: {
          commitCount,
          totalCommittedFibers,
          distinctComponents: commitComponents.length,
          components: commitComponents,
        },
        domChanges: {
          mutationRecords,
          addedElements,
          removedElements,
          textMutations,
          attributeMutations,
          distinctTargets: mutatedTargets.size,
          portalMutations,
        },
      },
      boundaries,
      unexpectedCalls,
    };
  }

  return {
    recordCall(component: string, file: string) {
      if (!active) {
        return;
      }
      const key = `${file}#${component}`;
      const stat = callCounts.get(key) ?? { component, file, rawCalls: 0 };
      stat.rawCalls += 1;
      callCounts.set(key, stat);
    },
    setDraftStore(store: DraftStoreAdapter) {
      draftStore = store;
    },
    startWindow,
    stopWindow,
    isWindowActive() {
      return active;
    },
    getEnvironment,
  };
}
