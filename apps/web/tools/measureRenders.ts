import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { chromium, type Browser, type BrowserContext, type Locator, type Page } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';

import {
  assertEnforcedBoundaries,
  assertInstrumentationAlive,
  assertSanitizedDiagnostics,
  type BoundarySpec,
  type ProbeWindowResult,
} from '../dev/renderProbeCore.ts';
import { translate } from '../e2e/lib/i18n.ts';
import { metaboxMocks } from '../mocks/server.ts';
import { CONNECTIONS_NS } from '../src/pages/Connections/i18n/Connections.namespace.generated.ts';
import { EDITOR_NS } from '../src/pages/Editor/i18n/Editor.namespace.generated.ts';
import { RULE_SETS_NS } from '../src/pages/RuleSets/i18n/RuleSets.namespace.generated.ts';
import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { APP_SIDEBAR_NS } from '../src/widgets/AppSidebar/i18n/AppSidebar.namespace.generated.ts';
import { CONFIG_RAW_EDITOR_NS } from '../src/widgets/Config/ConfigRawEditor/i18n/ConfigRawEditor.namespace.generated.ts';
import { PROXY_GROUPS_NS } from '../src/widgets/ProxyGroups/i18n/ProxyGroups.namespace.generated.ts';
import { metaboxReactMcp, metaboxRenderProbe } from './devProbes.ts';
import { runVerifiedTargetAction, type TargetDescriptor } from './renderTargetGuard.ts';

const WEB_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_VIEWPORT = { width: 1440, height: 900 } as const;
const IDLE_WINDOW_MS = 350;
const STREAM_WINDOW_MS = 2400;
const STREAM_FLUSH_SETTLE_MS = 600;
const SETTLE_PAUSE_MS = 80;
const EFFECT_TIMEOUT_MS = 3000;
const BURST_KEY_DELAY_MS = 15;
const JSON_INDENT = 2;
const ARGV_START_INDEX = 2;
const TOP_COMPONENTS_LIMIT = 8;
const EXPECTED_MCP_TOOL_COUNT = 11;
const OVERCOUNT_THRESHOLD = 100;
const NODE_NAME_APPENDED_CHARS = 5;
const RAW_FIND_TOTAL_CHARS = 3;
const RAW_BURST_SPACES = 2;
const RAW_INSERTED_SPACES = 4;

const TARGET_PROXY_SERVER = 'sub-eu/eu-reality';
const TARGET_OUTBOUND_NODE = 'node-a-vless-reality';
const NODE_NAME_LABEL = 'Name';

export type ScenarioGroup = 'controls' | 'proxy-norm' | 'node-form' | 'list-search' | 'raw-json';

export type InteractionKind =
  | 'idle'
  | 'stream-live'
  | 'stream-paused'
  | 'pointer'
  | 'keyboard'
  | 'first-edit'
  | 'subsequent-edit'
  | 'burst-typing'
  | 'erase'
  | 'reset'
  | 'escape';

export interface ActionMeasurement extends ProbeWindowResult {
  readonly id: string;
  readonly group: ScenarioGroup;
  readonly interaction: InteractionKind;
  readonly route: {
    readonly before: string;
    readonly after: string;
  };
  readonly target: TargetDescriptor | null;
  readonly precondition: {
    readonly description: string;
    readonly streamMode: 'live' | 'paused' | 'unsubscribed';
    readonly draftDirty: boolean;
  };
  readonly observedEffect: {
    readonly kind: 'none' | 'value' | 'focus' | 'disclosure' | 'stream' | 'draft';
    readonly summary: string;
    readonly valueChanged: boolean;
    readonly valueLengthBefore: number | null;
    readonly valueLengthAfter: number | null;
    readonly focusChanged: boolean;
    readonly leftFormToPortal: boolean;
  };
}

export interface ReactMcpEvaluationReport {
  readonly listenerRegisteredBeforeReact: boolean;
  readonly toolGroupName: string;
  readonly discoveredTools: readonly string[];
  readonly mountedRootComponentsFound: number;
  readonly proxyHelpCommitOvercount: {
    readonly commitsRecorded: number;
    readonly mcpChangedComponentsInCommit: number;
    readonly directProxiesPageCalls: number;
    readonly overcountConfirmed: boolean;
  };
}

export interface RenderMeasurementReport {
  readonly generatedAt: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly actions: readonly ActionMeasurement[];
  readonly reactMcpEvaluation?: ReactMcpEvaluationReport;
  readonly smokeCheck?: {
    readonly cleanPassed: boolean;
    readonly deliberateUnrelatedRenderCaught: boolean;
    readonly caughtMessage: string;
  };
}

interface CliOptions {
  readonly outPath: string | null;
  readonly scenarioFilter: string | null;
  readonly verifyReactMcp: boolean;
  readonly smoke: boolean;
}

function parseCliArgs(argv: readonly string[]): CliOptions {
  let outPath: string | null = null;
  let scenarioFilter: string | null = null;
  let verifyReactMcp = false;
  let smoke = false;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv.at(index);
    if (token === '--out') {
      const next = argv.at(index + 1);
      if (next === undefined || next.startsWith('--')) {
        throw new Error('Missing file path after --out');
      }
      outPath = path.resolve(next);
      index += 1;
    } else if (token === '--scenario') {
      const next = argv.at(index + 1);
      if (next === undefined || next.startsWith('--')) {
        throw new Error('Missing value after --scenario');
      }
      scenarioFilter = next;
      index += 1;
    } else if (token === '--verify-react-mcp') {
      verifyReactMcp = true;
    } else if (token === '--smoke') {
      smoke = true;
    } else {
      throw new Error(`Unknown flag: ${String(token)}`);
    }
  }

  return { outPath, scenarioFilter, verifyReactMcp, smoke };
}

async function startProbeDevServer(mode: 'render-probe' | 'react-mcp'): Promise<{
  server: ViteDevServer;
  baseUrl: string;
}> {
  const probeEnv = mode === 'render-probe' ? { METABOX_RENDER_PROBE: '1' } : { METABOX_REACT_MCP: '1' };

  // Disable automatic config-file loading of vite.config.ts's env-driven probe plugins by clearing
  // process.env probe flags during createServer, so each probe plugin is registered exactly once.
  const savedEnv = {
    METABOX_MOCK: process.env.METABOX_MOCK,
    METABOX_SCAN: process.env.METABOX_SCAN,
    METABOX_REACT_MCP: process.env.METABOX_REACT_MCP,
    METABOX_RENDER_PROBE: process.env.METABOX_RENDER_PROBE,
    METABOX_REACT: process.env.METABOX_REACT,
  };
  delete process.env.METABOX_MOCK;
  delete process.env.METABOX_SCAN;
  delete process.env.METABOX_REACT_MCP;
  delete process.env.METABOX_RENDER_PROBE;
  delete process.env.METABOX_REACT;

  let server: ViteDevServer;
  try {
    server = await createServer({
      root: WEB_ROOT,
      configFile: path.join(WEB_ROOT, 'vite.config.ts'),
      logLevel: 'error',
      server: {
        host: '127.0.0.1',
        port: 0,
        strictPort: false,
      },
      plugins: [metaboxMocks(), metaboxReactMcp(probeEnv), metaboxRenderProbe(WEB_ROOT, probeEnv)],
    });
  } finally {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }

  await server.listen();
  const address = server.httpServer?.address();
  if (address === null || address === undefined || typeof address === 'string') {
    await server.close();
    throw new Error('Failed to bind ephemeral Vite dev server port.');
  }

  return {
    server,
    baseUrl: `http://127.0.0.1:${String(address.port)}`,
  };
}

interface DiscoveredMcpTool {
  name: string;
  execute: (args?: Record<string, unknown>) => unknown;
}

interface DiscoveredMcpGroup {
  name: string;
  tools: DiscoveredMcpTool[];
}

interface BrowserElementRef {
  readonly id: string;
  readonly tagName: string;
  getAttribute: (name: string) => string | null;
  setSelectionRange?: (start: number, end: number) => void;
}

interface BrowserEvalGlobal {
  location: { pathname: string; search: string };
  document: {
    body: BrowserElementRef | null;
    activeElement: BrowserElementRef | null;
    getElementById: (id: string) => BrowserElementRef | null;
  };
  CustomEvent: new (type: string) => { respondWith?: (group: DiscoveredMcpGroup) => void };
  dispatchEvent: (event: unknown) => boolean;
  __METABOX_RENDER_FIXTURES__?: boolean;
  __metaboxMockStream?: {
    pause: () => void;
    resume: () => void;
    emittedBatches: () => number;
  };
  __metaboxRenderProbe?: {
    recordCall: (component: string, file: string) => void;
    readDraftDirty: () => Promise<boolean>;
    startWindow: () => Promise<void>;
    stopWindow: (items: readonly BoundarySpec[]) => ProbeWindowResult;
  };
  __dtmcpTestGroup?: DiscoveredMcpGroup;
}

async function createDeterministicContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: DESKTOP_VIEWPORT,
    locale: 'en-US',
    reducedMotion: 'reduce',
  });
  await context.addInitScript(() => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- browser init script runs inside Chromium page global.
    (globalThis as unknown as BrowserEvalGlobal).__METABOX_RENDER_FIXTURES__ = true;
  });
  return context;
}

async function sleep(ms: number): Promise<void> {
  await new Promise<void>(function waitForDelay(resolve) {
    setTimeout(resolve, ms);
  });
}

async function readSanitizedRoute(page: Page): Promise<string> {
  return page.evaluate(() => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
    const browserGlobal = globalThis as unknown as BrowserEvalGlobal;
    const keys = [...new URLSearchParams(browserGlobal.location.search).keys()].sort();
    return keys.length === 0 ? browserGlobal.location.pathname : `${browserGlobal.location.pathname}?${keys.join('&')}`;
  });
}

async function setMockStreamPaused(page: Page, paused: boolean): Promise<void> {
  await page.evaluate((nextPaused) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
    const controls = (globalThis as unknown as BrowserEvalGlobal).__metaboxMockStream;
    if (nextPaused) {
      controls?.pause();
    } else {
      controls?.resume();
    }
  }, paused);
}

async function readEmittedStreamBatches(page: Page): Promise<number> {
  return page.evaluate(() => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
    const controls = (globalThis as unknown as BrowserEvalGlobal).__metaboxMockStream;
    return controls?.emittedBatches() ?? 0;
  });
}

async function readDraftDirty(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
    const probe = (globalThis as unknown as BrowserEvalGlobal).__metaboxRenderProbe;
    if (probe === undefined) {
      throw new Error('__metaboxRenderProbe is not installed on window.');
    }
    return probe.readDraftDirty();
  });
}

async function startProbeWindow(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
    const probe = (globalThis as unknown as BrowserEvalGlobal).__metaboxRenderProbe;
    if (probe === undefined) {
      throw new Error('__metaboxRenderProbe is not installed on window.');
    }
    await probe.startWindow();
  });
}

async function stopProbeWindow(page: Page, boundaries: readonly BoundarySpec[]): Promise<ProbeWindowResult> {
  return page.evaluate((specs) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
    const probe = (globalThis as unknown as BrowserEvalGlobal).__metaboxRenderProbe;
    if (probe === undefined) {
      throw new Error('__metaboxRenderProbe is not installed on window.');
    }
    return probe.stopWindow(specs);
  }, boundaries);
}

async function readActiveFocusKey(page: Page): Promise<string> {
  return page.evaluate(() => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
    const doc = (globalThis as unknown as BrowserEvalGlobal).document;
    const active = doc.activeElement;
    if (active === null || active === doc.body) {
      return 'body';
    }
    const role = active.getAttribute('role') ?? active.tagName.toLowerCase();
    const label = active.getAttribute('aria-label') ?? active.id;
    return `${role}:${label}`;
  });
}

interface MeasureTargetStepOptions {
  readonly page: Page;
  readonly id: string;
  readonly group: ScenarioGroup;
  readonly interaction: InteractionKind;
  readonly locator: Locator;
  readonly target: TargetDescriptor;
  readonly precondition: string;
  readonly streamMode: 'live' | 'paused' | 'unsubscribed';
  readonly effectKind: ActionMeasurement['observedEffect']['kind'];
  readonly readValueLength?: () => Promise<number>;
  readonly act: () => Promise<void>;
  readonly verifyEffect: (
    beforeFocus: string,
    afterFocus: string,
    beforeLen: number | null,
    afterLen: number | null
  ) =>
    | Promise<{ readonly effective: boolean; readonly summary: string }>
    | { readonly effective: boolean; readonly summary: string };
  readonly boundaries: readonly BoundarySpec[];
  readonly settleMs?: number;
}

async function measureTargetStep(options: MeasureTargetStepOptions): Promise<ActionMeasurement> {
  const {
    page,
    id,
    group,
    interaction,
    locator,
    target,
    precondition,
    streamMode,
    effectKind,
    readValueLength,
    act,
    verifyEffect,
    boundaries,
    settleMs = SETTLE_PAUSE_MS,
  } = options;

  await sleep(SETTLE_PAUSE_MS);
  const [routeBefore, draftDirty, beforeFocus, beforeLen] = await Promise.all([
    readSanitizedRoute(page),
    readDraftDirty(page),
    readActiveFocusKey(page),
    readValueLength === undefined ? Promise.resolve(null) : readValueLength(),
  ]);

  let afterLen: number | null = null;
  let afterFocus = beforeFocus;

  await startProbeWindow(page);
  let effectOutcome: { readonly effective: boolean; readonly summary: string };
  try {
    effectOutcome = await runVerifiedTargetAction(
      locator,
      target,
      async () => {
        await act();
        if (settleMs > 0) {
          await sleep(settleMs);
        }
      },
      async () => {
        [afterFocus, afterLen] = await Promise.all([
          readActiveFocusKey(page),
          readValueLength === undefined ? Promise.resolve(null) : readValueLength(),
        ]);
        return verifyEffect(beforeFocus, afterFocus, beforeLen, afterLen);
      }
    );
  } catch (error) {
    await stopProbeWindow(page, boundaries);
    throw error;
  }

  const [probeResult, routeAfter] = await Promise.all([stopProbeWindow(page, boundaries), readSanitizedRoute(page)]);
  assertInstrumentationAlive(id, probeResult);
  assertEnforcedBoundaries(id, probeResult);

  const measurement: ActionMeasurement = {
    id,
    group,
    interaction,
    route: { before: routeBefore, after: routeAfter },
    target,
    precondition: {
      description: precondition,
      streamMode,
      draftDirty,
    },
    observedEffect: {
      kind: effectKind,
      summary: effectOutcome.summary,
      valueChanged: beforeLen !== afterLen,
      valueLengthBefore: beforeLen,
      valueLengthAfter: afterLen,
      focusChanged: beforeFocus !== afterFocus || probeResult.focusTransitions.length > 0,
      leftFormToPortal: probeResult.leftFormToPortal,
    },
    ...probeResult,
  };

  assertSanitizedDiagnostics(measurement);
  return measurement;
}

async function measurePassiveInterval(options: {
  readonly page: Page;
  readonly id: string;
  readonly interaction: 'idle' | 'stream-live' | 'stream-paused';
  readonly precondition: string;
  readonly streamMode: 'live' | 'paused' | 'unsubscribed';
  readonly durationMs: number;
  readonly boundaries: readonly BoundarySpec[];
}): Promise<ActionMeasurement> {
  const { page, id, interaction, precondition, streamMode, durationMs, boundaries } = options;
  await sleep(SETTLE_PAUSE_MS);
  const [routeBefore, draftDirty, batchesBefore] = await Promise.all([
    readSanitizedRoute(page),
    readDraftDirty(page),
    readEmittedStreamBatches(page),
  ]);

  await startProbeWindow(page);
  await sleep(durationMs);
  const [probeResult, batchesAfter, routeAfter] = await Promise.all([
    stopProbeWindow(page, boundaries),
    readEmittedStreamBatches(page),
    readSanitizedRoute(page),
  ]);

  assertInstrumentationAlive(id, probeResult);
  assertEnforcedBoundaries(id, probeResult);

  const deltaBatches = batchesAfter - batchesBefore;
  if (interaction === 'stream-live' && deltaBatches === 0) {
    throw new Error('[RENDER TARGET] Live stream interval observed zero mock stream batches.');
  }
  if (interaction === 'stream-paused' && deltaBatches !== 0) {
    throw new Error(`[RENDER TARGET] Paused stream interval still emitted ${String(deltaBatches)} batches.`);
  }

  const measurement: ActionMeasurement = {
    id,
    group: 'controls',
    interaction,
    route: { before: routeBefore, after: routeAfter },
    target: null,
    precondition: {
      description: precondition,
      streamMode,
      draftDirty,
    },
    observedEffect: {
      kind: interaction === 'idle' ? 'none' : 'stream',
      summary: `stream batches delta ${String(deltaBatches)}, commits ${String(probeResult.signals.commits.commitCount)}`,
      valueChanged: false,
      valueLengthBefore: null,
      valueLengthAfter: null,
      focusChanged: probeResult.focusTransitions.length > 0,
      leftFormToPortal: probeResult.leftFormToPortal,
    },
    ...probeResult,
  };

  assertSanitizedDiagnostics(measurement);
  return measurement;
}

async function runControlScenarios(browser: Browser, baseUrl: string): Promise<ActionMeasurement[]> {
  const context = await createDeterministicContext(browser);
  const page = await context.newPage();
  const results: ActionMeasurement[] = [];

  try {
    await page.goto(`${baseUrl}/config/outbounds`);
    await page.getByRole('button', { name: TARGET_OUTBOUND_NODE, exact: true }).waitFor({ state: 'visible' });
    await setMockStreamPaused(page, true);

    results.push(
      await measurePassiveInterval({
        page,
        id: 'idle-control',
        interaction: 'idle',
        precondition: 'Outbounds list settled with no user input and mock stream paused',
        streamMode: 'unsubscribed',
        durationMs: IDLE_WINDOW_MS,
        boundaries: [
          { component: 'SectionNodes', maxRenderPasses: 0, enforce: true },
          { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
        ],
      })
    );

    await setMockStreamPaused(page, false);
    await page.goto(`${baseUrl}/overview`);
    await page.getByRole('heading', { name: translate(SHARED_NS, 'section.overview') }).waitFor({ state: 'visible' });
    await sleep(SETTLE_PAUSE_MS);

    results.push(
      await measurePassiveInterval({
        page,
        id: 'stream-live',
        interaction: 'stream-live',
        precondition: 'Overview screen settled with 1 s mock runtime stream active',
        streamMode: 'live',
        durationMs: STREAM_WINDOW_MS,
        boundaries: [
          { component: 'OverviewPage', maxRenderPasses: 0 },
          { component: 'OverviewOutbounds', maxRenderPasses: 0 },
          { component: 'OverviewTraffic', maxRenderPasses: 0 },
          { component: 'OverviewReadings', maxRenderPasses: 0 },
          { component: 'AppSidebar', maxRenderPasses: 0 },
        ],
      })
    );

    await setMockStreamPaused(page, true);
    await sleep(STREAM_FLUSH_SETTLE_MS);
    results.push(
      await measurePassiveInterval({
        page,
        id: 'stream-paused',
        interaction: 'stream-paused',
        precondition: 'Overview screen with mock runtime stream events paused',
        streamMode: 'paused',
        durationMs: STREAM_WINDOW_MS,
        boundaries: [
          { component: 'OverviewOutbounds', maxRenderPasses: 0 },
          { component: 'OverviewTraffic', maxRenderPasses: 0 },
          { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
        ],
      })
    );
  } finally {
    await context.close();
  }

  return results;
}

async function runProxyNormScenarios(browser: Browser, baseUrl: string): Promise<ActionMeasurement[]> {
  const context = await createDeterministicContext(browser);
  const page = await context.newPage();
  const results: ActionMeasurement[] = [];

  const normHelpName = translate(PROXY_GROUPS_NS, 'metadata.normHelpLabel');
  const normFieldName = translate(PROXY_GROUPS_NS, 'metadata.normField', { tag: TARGET_PROXY_SERVER });
  const editNormName = translate(PROXY_GROUPS_NS, 'metadata.editNorm', { tag: TARGET_PROXY_SERVER });
  const saveNormName = translate(PROXY_GROUPS_NS, 'metadata.saveNorm', { tag: TARGET_PROXY_SERVER });
  const resetNormName = translate(PROXY_GROUPS_NS, 'metadata.resetNorm', { tag: TARGET_PROXY_SERVER });

  const proxyBoundaries: readonly BoundarySpec[] = [
    { component: 'ProxiesPage', maxRenderPasses: 0 },
    { component: 'ProxyGroupCard', maxRenderPasses: 0, maxUniqueInstances: 0 },
    { component: 'ProxyNodeTileProto', maxRenderPasses: 1, maxUniqueInstances: 1 },
    { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
  ];

  try {
    await page.goto(`${baseUrl}/proxies`);
    const proxyGroup = page.getByRole('group', { name: 'proxy', exact: true });
    await proxyGroup.waitFor({ state: 'visible' });
    await setMockStreamPaused(page, true);

    const helpTrigger = proxyGroup.getByRole('button', { name: normHelpName, exact: true });
    const helpDialog = page.getByRole('dialog', { name: normHelpName, exact: true });

    results.push(
      await measureTargetStep({
        page,
        id: 'proxy-norm-help-pointer',
        group: 'proxy-norm',
        interaction: 'pointer',
        locator: helpTrigger,
        target: { role: 'button', name: normHelpName },
        precondition: 'Proxies group card visible with norm help popover closed',
        streamMode: 'paused',
        effectKind: 'disclosure',
        act: async () => {
          await helpTrigger.click();
          await helpDialog.waitFor({ state: 'visible', timeout: EFFECT_TIMEOUT_MS });
        },
        verifyEffect: async () => {
          const open = await helpDialog.isVisible();
          return { effective: open, summary: `norm help popover visible=${String(open)}` };
        },
        boundaries: [
          { component: 'ProxiesPage', maxRenderPasses: 0, enforce: true },
          { component: 'ProxyGroupCard', maxRenderPasses: 0, enforce: true },
          { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
        ],
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'proxy-norm-help-escape',
        group: 'proxy-norm',
        interaction: 'escape',
        locator: helpDialog,
        target: { role: 'dialog', name: normHelpName },
        precondition: 'Norm help popover open on proxy group card',
        streamMode: 'paused',
        effectKind: 'disclosure',
        act: async () => {
          await page.keyboard.press('Escape');
          await helpDialog.waitFor({ state: 'hidden', timeout: EFFECT_TIMEOUT_MS });
        },
        verifyEffect: async () => {
          const closed = !(await helpDialog.isVisible());
          return { effective: closed, summary: `norm help popover closed=${String(closed)}` };
        },
        boundaries: [
          { component: 'ProxiesPage', maxRenderPasses: 0, enforce: true },
          { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
        ],
      })
    );

    const normInput = proxyGroup.getByRole('textbox', { name: normFieldName, exact: true });
    const editButton = proxyGroup.getByRole('button', { name: editNormName, exact: true });
    const readInputLen = async () => (await normInput.inputValue()).length;

    results.push(
      await measureTargetStep({
        page,
        id: 'proxy-norm-open-pointer',
        group: 'proxy-norm',
        interaction: 'pointer',
        locator: editButton,
        target: { role: 'button', name: editNormName },
        precondition: 'Server norm field is read-only before pointer activation',
        streamMode: 'paused',
        effectKind: 'focus',
        readValueLength: readInputLen,
        act: async () => {
          await editButton.click();
        },
        verifyEffect: async () => {
          const readOnly = await normInput.getAttribute('readonly');
          return { effective: readOnly === null, summary: `norm field editable=${String(readOnly === null)}` };
        },
        boundaries: proxyBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'proxy-norm-first-edit',
        group: 'proxy-norm',
        interaction: 'first-edit',
        locator: normInput,
        target: { role: 'textbox', name: normFieldName },
        precondition: 'Norm editor open and focused on selected value',
        streamMode: 'paused',
        effectKind: 'value',
        readValueLength: readInputLen,
        act: async () => {
          await page.keyboard.type('1');
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === 1,
          summary: `value length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries: [
          { component: 'ProxiesPage', maxRenderPasses: 0, enforce: true },
          { component: 'ProxyGroupCard', maxRenderPasses: 0, enforce: true },
          { component: 'ProxyNodeTileProto', maxRenderPasses: 0, enforce: true },
          { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
        ],
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'proxy-norm-subsequent-edit',
        group: 'proxy-norm',
        interaction: 'subsequent-edit',
        locator: normInput,
        target: { role: 'textbox', name: normFieldName },
        precondition: 'Norm editor already holds one digit',
        streamMode: 'paused',
        effectKind: 'value',
        readValueLength: readInputLen,
        act: async () => {
          await page.keyboard.type('2');
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === (beforeLen ?? 0) + 1,
          summary: `value length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries: proxyBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'proxy-norm-burst-typing',
        group: 'proxy-norm',
        interaction: 'burst-typing',
        locator: normInput,
        target: { role: 'textbox', name: normFieldName },
        precondition: 'Norm editor holds two digits before burst input',
        streamMode: 'paused',
        effectKind: 'value',
        readValueLength: readInputLen,
        act: async () => {
          await normInput.pressSequentially('35', { delay: BURST_KEY_DELAY_MS });
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen !== null && beforeLen !== null && afterLen > beforeLen,
          summary: `value length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries: proxyBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'proxy-norm-escape',
        group: 'proxy-norm',
        interaction: 'escape',
        locator: normInput,
        target: { role: 'textbox', name: normFieldName },
        precondition: 'Norm editor dirty and open before Escape cancellation',
        streamMode: 'paused',
        effectKind: 'focus',
        readValueLength: readInputLen,
        act: async () => {
          await page.keyboard.press('Escape');
        },
        verifyEffect: async () => {
          const readOnly = await normInput.getAttribute('readonly');
          return {
            effective: readOnly !== null,
            summary: `norm editor cancelled readonly=${String(readOnly !== null)}`,
          };
        },
        boundaries: proxyBoundaries,
      })
    );

    await editButton.focus();
    results.push(
      await measureTargetStep({
        page,
        id: 'proxy-norm-open-keyboard',
        group: 'proxy-norm',
        interaction: 'keyboard',
        locator: editButton,
        target: { role: 'button', name: editNormName },
        precondition: 'Edit norm button focused for keyboard Enter activation',
        streamMode: 'paused',
        effectKind: 'focus',
        act: async () => {
          await page.keyboard.press('Enter');
        },
        verifyEffect: async () => {
          const readOnly = await normInput.getAttribute('readonly');
          return { effective: readOnly === null, summary: `keyboard opened norm editor=${String(readOnly === null)}` };
        },
        boundaries: proxyBoundaries,
      })
    );

    await page.keyboard.type('125');
    const saveButton = proxyGroup.getByRole('button', { name: saveNormName, exact: true });
    const resetButton = proxyGroup.getByRole('button', { name: resetNormName, exact: true });
    results.push(
      await measureTargetStep({
        page,
        id: 'proxy-norm-save',
        group: 'proxy-norm',
        interaction: 'pointer',
        locator: saveButton,
        target: { role: 'button', name: saveNormName },
        precondition: 'Valid manual norm entered and save button visible',
        streamMode: 'paused',
        effectKind: 'value',
        act: async () => {
          await saveButton.click();
          await resetButton.waitFor({ state: 'visible', timeout: EFFECT_TIMEOUT_MS });
        },
        verifyEffect: async () => {
          const resetVisible = await resetButton.isVisible();
          return { effective: resetVisible, summary: `manual norm saved resetVisible=${String(resetVisible)}` };
        },
        boundaries: proxyBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'proxy-norm-reset',
        group: 'proxy-norm',
        interaction: 'reset',
        locator: resetButton,
        target: { role: 'button', name: resetNormName },
        precondition: 'Manual norm active with Return to auto control visible',
        streamMode: 'paused',
        effectKind: 'value',
        act: async () => {
          await resetButton.click();
          await resetButton.waitFor({ state: 'hidden', timeout: EFFECT_TIMEOUT_MS });
        },
        verifyEffect: async () => {
          const hiddenAfter = !(await resetButton.isVisible());
          return { effective: hiddenAfter, summary: `manual norm reset to auto=${String(hiddenAfter)}` };
        },
        boundaries: proxyBoundaries,
      })
    );
  } finally {
    await context.close();
  }

  return results;
}

async function runNodeFormScenarios(browser: Browser, baseUrl: string): Promise<ActionMeasurement[]> {
  const context = await createDeterministicContext(browser);
  const page = await context.newPage();
  const results: ActionMeasurement[] = [];

  const helpButtonName = translate(SHARED_NS, 'configField.help', { name: NODE_NAME_LABEL });
  const closeHelpName = translate(SHARED_NS, 'configField.closeHelp');

  const nodeEditBoundaries: readonly BoundarySpec[] = [
    { component: 'ConfigLayout', maxRenderPasses: 0 },
    { component: 'SectionNodes', maxRenderPasses: 0 },
    { component: 'ConfigNodeRow', maxRenderPasses: 1, maxUniqueInstances: 1 },
    { component: 'ConfigNodeFormBody', maxRenderPasses: 0 },
    { component: 'ConfigNodeFormFieldRow', maxRenderPasses: 1, maxUniqueInstances: 1 },
    { component: 'AppSidebar', maxRenderPasses: 0 },
  ];

  try {
    await page.goto(`${baseUrl}/config/outbounds`);
    const nodeRowButton = page.getByRole('button', { name: TARGET_OUTBOUND_NODE, exact: true });
    await nodeRowButton.waitFor({ state: 'visible' });
    await setMockStreamPaused(page, true);
    await nodeRowButton.click();

    await page.getByRole('complementary', { name: TARGET_OUTBOUND_NODE, exact: true }).waitFor({ state: 'visible' });
    const activePanel = page.getByRole('complementary');
    const nameInput = activePanel.getByRole('textbox', { name: NODE_NAME_LABEL, exact: true });
    await nameInput.waitFor({ state: 'visible' });
    await nameInput.focus();
    await page.keyboard.press('End');

    const readNameLen = async () => (await nameInput.inputValue()).length;

    results.push(
      await measureTargetStep({
        page,
        id: 'node-name-first-edit',
        group: 'node-form',
        interaction: 'first-edit',
        locator: nameInput,
        target: { role: 'textbox', name: NODE_NAME_LABEL },
        precondition: 'Outbound side panel open on clean draft with caret at end of Name field',
        streamMode: 'unsubscribed',
        effectKind: 'draft',
        readValueLength: readNameLen,
        act: async () => {
          await page.keyboard.type('x');
        },
        verifyEffect: async (_bf, _af, beforeLen, afterLen) => {
          const dirty = await readDraftDirty(page);
          return {
            effective: dirty && afterLen === (beforeLen ?? 0) + 1,
            summary: `value length ${String(beforeLen)} -> ${String(afterLen)}, draftDirty=${String(dirty)}`,
          };
        },
        boundaries: nodeEditBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'node-name-subsequent-edit',
        group: 'node-form',
        interaction: 'subsequent-edit',
        locator: nameInput,
        target: { role: 'textbox', name: NODE_NAME_LABEL },
        precondition: 'Name field already dirty after first edit',
        streamMode: 'unsubscribed',
        effectKind: 'draft',
        readValueLength: readNameLen,
        act: async () => {
          await page.keyboard.type('y');
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === (beforeLen ?? 0) + 1,
          summary: `value length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries: nodeEditBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'node-name-burst-typing',
        group: 'node-form',
        interaction: 'burst-typing',
        locator: nameInput,
        target: { role: 'textbox', name: NODE_NAME_LABEL },
        precondition: 'Name field dirty before three-character burst',
        streamMode: 'unsubscribed',
        effectKind: 'draft',
        readValueLength: readNameLen,
        act: async () => {
          await nameInput.pressSequentially('123', { delay: BURST_KEY_DELAY_MS });
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen !== null && beforeLen !== null && afterLen > beforeLen,
          summary: `value length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries: nodeEditBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'node-name-erase',
        group: 'node-form',
        interaction: 'erase',
        locator: nameInput,
        target: { role: 'textbox', name: NODE_NAME_LABEL },
        precondition: 'Name field holds 5 appended characters before erasing back to clean value',
        streamMode: 'unsubscribed',
        effectKind: 'draft',
        readValueLength: readNameLen,
        act: async () => {
          for (let count = 0; count < NODE_NAME_APPENDED_CHARS; count += 1) {
            await page.keyboard.press('Backspace');
          }
        },
        verifyEffect: async (_bf, _af, beforeLen, afterLen) => {
          const dirty = await readDraftDirty(page);
          return {
            effective: !dirty && afterLen === TARGET_OUTBOUND_NODE.length,
            summary: `value length ${String(beforeLen)} -> ${String(afterLen)}, draftDirty=${String(dirty)}`,
          };
        },
        boundaries: nodeEditBoundaries,
      })
    );

    await nameInput.focus();
    const helpTrigger = activePanel.getByRole('button', { name: helpButtonName, exact: true });
    const closeHelpButton = page.getByRole('button', { name: closeHelpName, exact: true });

    results.push(
      await measureTargetStep({
        page,
        id: 'node-field-help-pointer',
        group: 'node-form',
        interaction: 'pointer',
        locator: helpTrigger,
        target: { role: 'button', name: helpButtonName },
        precondition: 'Name input inside <form> holds focus before real pointer click on field help trigger',
        streamMode: 'unsubscribed',
        effectKind: 'focus',
        act: async () => {
          await helpTrigger.click();
          await closeHelpButton.waitFor({ state: 'visible', timeout: EFFECT_TIMEOUT_MS });
        },
        verifyEffect: async () => {
          const open = await closeHelpButton.isVisible();
          return { effective: open, summary: `field help popover opened=${String(open)}` };
        },
        boundaries: [
          { component: 'SectionNodes', maxRenderPasses: 0, enforce: true },
          { component: 'ConfigNodeFormBody', maxRenderPasses: 0 },
          { component: 'ConfigNodeFormFieldRow', maxRenderPasses: 0, maxUniqueInstances: 0 },
          { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
        ],
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'node-field-help-escape',
        group: 'node-form',
        interaction: 'escape',
        locator: closeHelpButton,
        target: { role: 'button', name: closeHelpName },
        precondition: 'Field help popover open in portal',
        streamMode: 'unsubscribed',
        effectKind: 'disclosure',
        act: async () => {
          await page.keyboard.press('Escape');
          await closeHelpButton.waitFor({ state: 'hidden', timeout: EFFECT_TIMEOUT_MS });
        },
        verifyEffect: async () => {
          const closed = !(await closeHelpButton.isVisible());
          return { effective: closed, summary: `field help popover closed=${String(closed)}` };
        },
        boundaries: [
          { component: 'SectionNodes', maxRenderPasses: 0, enforce: true },
          { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
        ],
      })
    );

    await helpTrigger.focus();
    results.push(
      await measureTargetStep({
        page,
        id: 'node-field-help-keyboard',
        group: 'node-form',
        interaction: 'keyboard',
        locator: helpTrigger,
        target: { role: 'button', name: helpButtonName },
        precondition: 'Field help trigger focused for keyboard Enter open',
        streamMode: 'unsubscribed',
        effectKind: 'disclosure',
        act: async () => {
          await page.keyboard.press('Enter');
          await closeHelpButton.waitFor({ state: 'visible', timeout: EFFECT_TIMEOUT_MS });
        },
        verifyEffect: async () => {
          const open = await closeHelpButton.isVisible();
          return { effective: open, summary: `keyboard opened field help=${String(open)}` };
        },
        boundaries: [
          { component: 'SectionNodes', maxRenderPasses: 0, enforce: true },
          { component: 'ConfigNodeFormFieldRow', maxRenderPasses: 0 },
          { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
        ],
      })
    );
    await page.keyboard.press('Escape');
  } finally {
    await context.close();
  }

  return results;
}

interface SearchScreenConfig {
  readonly prefix: string;
  readonly path: string;
  readonly searchLabel: string;
  readonly pageComponent: string;
  readonly extraBoundaries: readonly BoundarySpec[];
  readonly firstChar: string;
  readonly secondChar: string;
  readonly burstChars: string;
  readonly emptyResetQuery: string;
  readonly resetButtonName: string;
}

async function runSingleListSearchSuite(
  browser: Browser,
  baseUrl: string,
  config: SearchScreenConfig
): Promise<ActionMeasurement[]> {
  const context = await createDeterministicContext(browser);
  const page = await context.newPage();
  const results: ActionMeasurement[] = [];

  const boundaries: readonly BoundarySpec[] = [
    { component: config.pageComponent, maxRenderPasses: 0 },
    ...config.extraBoundaries,
    { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
  ];

  try {
    await page.goto(`${baseUrl}${config.path}`);
    const searchBox = page.getByRole('textbox', { name: config.searchLabel, exact: true });
    await searchBox.waitFor({ state: 'visible' });
    await setMockStreamPaused(page, true);

    const readLen = async () => (await searchBox.inputValue()).length;

    results.push(
      await measureTargetStep({
        page,
        id: `${config.prefix}-focus-keyboard-slash`,
        group: 'list-search',
        interaction: 'keyboard',
        locator: searchBox,
        target: { role: 'textbox', name: config.searchLabel },
        precondition: `${config.path} loaded with search input unfocused`,
        streamMode: 'paused',
        effectKind: 'focus',
        readValueLength: readLen,
        act: async () => {
          await page.keyboard.press('/');
        },
        verifyEffect: (beforeFocus, afterFocus) => ({
          effective: beforeFocus !== afterFocus,
          summary: `slash shortcut moved focus ${beforeFocus} -> ${afterFocus}`,
        }),
        boundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: `${config.prefix}-first-edit`,
        group: 'list-search',
        interaction: 'first-edit',
        locator: searchBox,
        target: { role: 'textbox', name: config.searchLabel },
        precondition: `${config.path} search input focused and empty`,
        streamMode: 'paused',
        effectKind: 'value',
        readValueLength: readLen,
        act: async () => {
          await page.keyboard.type(config.firstChar);
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === 1,
          summary: `query length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: `${config.prefix}-subsequent-edit`,
        group: 'list-search',
        interaction: 'subsequent-edit',
        locator: searchBox,
        target: { role: 'textbox', name: config.searchLabel },
        precondition: `${config.path} search input holds 1 character`,
        streamMode: 'paused',
        effectKind: 'value',
        readValueLength: readLen,
        act: async () => {
          await page.keyboard.type(config.secondChar);
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === (beforeLen ?? 0) + 1,
          summary: `query length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: `${config.prefix}-burst-typing`,
        group: 'list-search',
        interaction: 'burst-typing',
        locator: searchBox,
        target: { role: 'textbox', name: config.searchLabel },
        precondition: `${config.path} search input holds 2 characters before burst`,
        streamMode: 'paused',
        effectKind: 'value',
        readValueLength: readLen,
        act: async () => {
          await searchBox.pressSequentially(config.burstChars, { delay: BURST_KEY_DELAY_MS });
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen !== null && beforeLen !== null && afterLen > beforeLen,
          summary: `query length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: `${config.prefix}-erase`,
        group: 'list-search',
        interaction: 'erase',
        locator: searchBox,
        target: { role: 'textbox', name: config.searchLabel },
        precondition: `${config.path} search input populated before Backspace erase`,
        streamMode: 'paused',
        effectKind: 'value',
        readValueLength: readLen,
        act: async () => {
          const currentLen = await readLen();
          for (let index = 0; index < currentLen; index += 1) {
            await page.keyboard.press('Backspace');
          }
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === 0,
          summary: `query length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries,
      })
    );

    await searchBox.click();
    await searchBox.pressSequentially(config.emptyResetQuery, { delay: BURST_KEY_DELAY_MS });
    const resetButton = page.getByRole('button', { name: config.resetButtonName, exact: true }).first();
    await resetButton.waitFor({ state: 'visible' });

    results.push(
      await measureTargetStep({
        page,
        id: `${config.prefix}-reset`,
        group: 'list-search',
        interaction: 'reset',
        locator: resetButton,
        target: { role: 'button', name: config.resetButtonName },
        precondition: `${config.path} search filtered to empty state with reset control visible`,
        streamMode: 'paused',
        effectKind: 'value',
        readValueLength: readLen,
        act: async () => {
          await resetButton.click();
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === 0,
          summary: `reset cleared query length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries,
      })
    );
  } finally {
    await context.close();
  }

  return results;
}

async function runListSearchScenarios(browser: Browser, baseUrl: string): Promise<ActionMeasurement[]> {
  const suites: readonly SearchScreenConfig[] = [
    {
      prefix: 'rules-search',
      path: '/config',
      searchLabel: translate(EDITOR_NS, 'search.label'),
      pageComponent: 'EditorPage',
      extraBoundaries: [
        { component: 'ConfigSectionSettings', maxRenderPasses: 0 },
        { component: 'EditorOrderHint', maxRenderPasses: 0 },
      ],
      firstChar: 'g',
      secondChar: 'e',
      burstChars: 'mini',
      emptyResetQuery: 'zzzz-no-match',
      resetButtonName: translate(EDITOR_NS, 'filter.resetAll'),
    },
    {
      prefix: 'rule-sets-search',
      path: '/config/rule-set',
      searchLabel: translate(RULE_SETS_NS, 'search.label'),
      pageComponent: 'RuleSetsPage',
      extraBoundaries: [{ component: 'ConfigCacheNotice', maxRenderPasses: 0 }],
      firstChar: 'g',
      secondChar: 'e',
      burstChars: 'mini',
      emptyResetQuery: 'zzzz-no-match',
      resetButtonName: translate(SHARED_NS, 'list.resetFilter'),
    },
    {
      prefix: 'connections-search',
      path: '/connections',
      searchLabel: translate(CONNECTIONS_NS, 'search.label'),
      pageComponent: 'ConnectionsPage',
      extraBoundaries: [
        { component: 'PageHeader', maxRenderPasses: 0 },
        { component: 'ConnectionsStreamStatus', maxRenderPasses: 0 },
      ],
      firstChar: 'v',
      secondChar: 'i',
      burstChars: 'deo',
      emptyResetQuery: 'zzzz-no-match',
      resetButtonName: translate(SHARED_NS, 'list.resetFilter'),
    },
  ];

  const collected: ActionMeasurement[] = [];
  for (const suite of suites) {
    // Suites execute sequentially so one Chromium page does not compete with another for main-thread work.
    // oxlint-disable-next-line no-await-in-loop
    const items = await runSingleListSearchSuite(browser, baseUrl, suite);
    collected.push(...items);
  }
  return collected;
}

async function runRawJsonScenarios(browser: Browser, baseUrl: string): Promise<ActionMeasurement[]> {
  const context = await createDeterministicContext(browser);
  const page = await context.newPage();
  const results: ActionMeasurement[] = [];

  const findLabel = translate(CONFIG_RAW_EDITOR_NS, 'search.label');
  const editorLabel = translate(CONFIG_RAW_EDITOR_NS, 'editor.label');
  const showSecretsName = translate(SHARED_NS, 'jsonMask.showSecrets');
  const hideSecretsName = translate(SHARED_NS, 'jsonMask.hideSecrets');

  const localSearchBoundaries: readonly BoundarySpec[] = [
    { component: 'RawConfigPage', maxRenderPasses: 0, enforce: true },
    { component: 'ConfigDnsAlignmentJsonPanel', maxRenderPasses: 0, enforce: true },
    { component: 'AppSidebar', maxRenderPasses: 0, enforce: true },
  ];

  const editorTypingBoundaries: readonly BoundarySpec[] = [
    { component: 'RawConfigPage', maxRenderPasses: 0 },
    { component: 'ConfigDnsAlignmentJsonPanel', maxRenderPasses: 0 },
    { component: 'AppSidebar', maxRenderPasses: 0 },
  ];

  try {
    await page.goto(`${baseUrl}/config/raw`);
    const findInput = page.getByRole('textbox', { name: findLabel, exact: true });
    const rawEditor = page.getByRole('textbox', { name: editorLabel, exact: true });
    await rawEditor.waitFor({ state: 'visible' });
    await setMockStreamPaused(page, true);

    const readFindLen = async () => (await findInput.inputValue()).length;
    const readEditorLen = async () => (await rawEditor.inputValue()).length;

    await findInput.click();
    results.push(
      await measureTargetStep({
        page,
        id: 'raw-json-search-first-edit',
        group: 'raw-json',
        interaction: 'first-edit',
        locator: findInput,
        target: { role: 'textbox', name: findLabel },
        precondition: 'Raw JSON screen loaded with masked secrets and empty Find input',
        streamMode: 'unsubscribed',
        effectKind: 'value',
        readValueLength: readFindLen,
        act: async () => {
          await page.keyboard.type('d');
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === 1,
          summary: `find query length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries: localSearchBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'raw-json-search-burst',
        group: 'raw-json',
        interaction: 'burst-typing',
        locator: findInput,
        target: { role: 'textbox', name: findLabel },
        precondition: 'Raw JSON Find input holds 1 character before burst',
        streamMode: 'unsubscribed',
        effectKind: 'value',
        readValueLength: readFindLen,
        act: async () => {
          await findInput.pressSequentially('ns', { delay: BURST_KEY_DELAY_MS });
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === RAW_FIND_TOTAL_CHARS,
          summary: `find query length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries: localSearchBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'raw-json-search-erase',
        group: 'raw-json',
        interaction: 'erase',
        locator: findInput,
        target: { role: 'textbox', name: findLabel },
        precondition: 'Raw JSON Find input holds 3 characters before erase',
        streamMode: 'unsubscribed',
        effectKind: 'value',
        readValueLength: readFindLen,
        act: async () => {
          for (let index = 0; index < RAW_FIND_TOTAL_CHARS; index += 1) {
            await page.keyboard.press('Backspace');
          }
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === 0,
          summary: `find query length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries: localSearchBoundaries,
      })
    );

    const showSecretsButton = page.getByRole('button', { name: showSecretsName, exact: true });
    results.push(
      await measureTargetStep({
        page,
        id: 'raw-json-reveal-secrets',
        group: 'raw-json',
        interaction: 'pointer',
        locator: showSecretsButton,
        target: { role: 'button', name: showSecretsName },
        precondition: 'Raw JSON editor is masked and read-only',
        streamMode: 'unsubscribed',
        effectKind: 'disclosure',
        readValueLength: readEditorLen,
        act: async () => {
          await showSecretsButton.click();
        },
        verifyEffect: async () => {
          const readOnly = await rawEditor.getAttribute('readonly');
          return { effective: readOnly === null, summary: `secrets revealed editable=${String(readOnly === null)}` };
        },
        boundaries: editorTypingBoundaries,
      })
    );

    await rawEditor.focus();
    await page.evaluate(() => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
      const textarea = (globalThis as unknown as BrowserEvalGlobal).document.getElementById('config-raw');
      textarea?.setSelectionRange?.(1, 1);
    });
    const cleanLength = await readEditorLen();

    results.push(
      await measureTargetStep({
        page,
        id: 'raw-json-first-edit',
        group: 'raw-json',
        interaction: 'first-edit',
        locator: rawEditor,
        target: { role: 'textbox', name: editorLabel },
        precondition: 'Unmasked JSON editor focused on clean document after opening brace',
        streamMode: 'unsubscribed',
        effectKind: 'draft',
        readValueLength: readEditorLen,
        act: async () => {
          await page.keyboard.type(' ');
        },
        verifyEffect: async (_bf, _af, beforeLen, afterLen) => {
          const dirty = await readDraftDirty(page);
          return {
            effective: dirty && afterLen === (beforeLen ?? 0) + 1,
            summary: `document length ${String(beforeLen)} -> ${String(afterLen)}, draftDirty=${String(dirty)}`,
          };
        },
        boundaries: editorTypingBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'raw-json-subsequent-edit',
        group: 'raw-json',
        interaction: 'subsequent-edit',
        locator: rawEditor,
        target: { role: 'textbox', name: editorLabel },
        precondition: 'Unmasked JSON editor already dirty before subsequent keystroke',
        streamMode: 'unsubscribed',
        effectKind: 'value',
        readValueLength: readEditorLen,
        settleMs: 220,
        act: async () => {
          await page.keyboard.type(' ');
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === (beforeLen ?? 0) + 1,
          summary: `document length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries: editorTypingBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'raw-json-burst-typing',
        group: 'raw-json',
        interaction: 'burst-typing',
        locator: rawEditor,
        target: { role: 'textbox', name: editorLabel },
        precondition: 'Unmasked JSON editor dirty before burst whitespace edits',
        streamMode: 'unsubscribed',
        effectKind: 'value',
        readValueLength: readEditorLen,
        settleMs: 220,
        act: async () => {
          await rawEditor.pressSequentially('  ', { delay: BURST_KEY_DELAY_MS });
        },
        verifyEffect: (_bf, _af, beforeLen, afterLen) => ({
          effective: afterLen === (beforeLen ?? 0) + RAW_BURST_SPACES,
          summary: `document length ${String(beforeLen)} -> ${String(afterLen)}`,
        }),
        boundaries: editorTypingBoundaries,
      })
    );

    results.push(
      await measureTargetStep({
        page,
        id: 'raw-json-erase',
        group: 'raw-json',
        interaction: 'erase',
        locator: rawEditor,
        target: { role: 'textbox', name: editorLabel },
        precondition: 'Unmasked JSON editor holds 4 inserted spaces before Backspace erase to clean text',
        streamMode: 'unsubscribed',
        effectKind: 'draft',
        readValueLength: readEditorLen,
        settleMs: 220,
        act: async () => {
          for (let index = 0; index < RAW_INSERTED_SPACES; index += 1) {
            await page.keyboard.press('Backspace');
          }
        },
        verifyEffect: async (_bf, _af, beforeLen, afterLen) => {
          const dirty = await readDraftDirty(page);
          return {
            effective: !dirty && afterLen === cleanLength,
            summary: `document length ${String(beforeLen)} -> ${String(afterLen)}, draftDirty=${String(dirty)}`,
          };
        },
        boundaries: editorTypingBoundaries,
      })
    );

    const hideSecretsButton = page.getByRole('button', { name: hideSecretsName, exact: true });
    results.push(
      await measureTargetStep({
        page,
        id: 'raw-json-hide-secrets',
        group: 'raw-json',
        interaction: 'pointer',
        locator: hideSecretsButton,
        target: { role: 'button', name: hideSecretsName },
        precondition: 'Unmasked JSON editor clean with Hide secrets button visible',
        streamMode: 'unsubscribed',
        effectKind: 'disclosure',
        act: async () => {
          await hideSecretsButton.click();
        },
        verifyEffect: async () => {
          const readOnly = await rawEditor.getAttribute('readonly');
          return { effective: readOnly !== null, summary: `secrets hidden readonly=${String(readOnly !== null)}` };
        },
        boundaries: editorTypingBoundaries,
      })
    );
  } finally {
    await context.close();
  }

  return results;
}

async function verifyReactDevtoolsMcpInChrome(
  browser: Browser,
  directProxyHelpMeasurement: ActionMeasurement | undefined
): Promise<ReactMcpEvaluationReport> {
  const [{ server, baseUrl }, context] = await Promise.all([
    startProbeDevServer('react-mcp'),
    createDeterministicContext(browser),
  ]);
  const page = await context.newPage();

  try {
    await page.goto(`${baseUrl}/proxies`);
    const proxyGroup = page.getByRole('group', { name: 'proxy', exact: true });
    await proxyGroup.waitFor({ state: 'visible' });
    await setMockStreamPaused(page, true);

    const cdp = await context.newCDPSession(page);
    const windowEval = await cdp.send('Runtime.evaluate', {
      expression: 'window',
      objectGroup: 'mcp-discovery',
    });
    const objectId = windowEval.result.objectId;
    if (objectId === undefined) {
      throw new Error('Failed to acquire window remoteObjectId over CDP.');
    }
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId });
    const hasDiscoveryListener = listeners.some((listener) => listener.type === 'devtoolstooldiscovery');
    if (!hasDiscoveryListener) {
      throw new Error('devtoolstooldiscovery listener was not found via Chrome DOMDebugger.getEventListeners.');
    }

    const discovery = await page.evaluate(() => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
      const browserGlobal = globalThis as unknown as BrowserEvalGlobal;
      const received: DiscoveredMcpGroup[] = [];
      const event = new browserGlobal.CustomEvent('devtoolstooldiscovery');
      event.respondWith = (group) => {
        received.push(group);
        browserGlobal.__dtmcpTestGroup = group;
      };
      browserGlobal.dispatchEvent(event);
      const group = received.at(0);
      if (group === undefined) {
        throw new Error('devtoolstooldiscovery event received no toolGroup response.');
      }

      const findTool = group.tools.find((tool) => tool.name === 'react_find_components');
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tool returns `{ totalCount }` per react-devtools-cdt-mcp contract.
      const findResult = findTool?.execute({ name: 'ProxiesPage' }) as { totalCount?: number } | undefined;
      return {
        toolGroupName: group.name,
        discoveredTools: group.tools.map((tool) => tool.name),
        mountedRootComponentsFound: findResult?.totalCount ?? 0,
      };
    });

    if (discovery.discoveredTools.length < EXPECTED_MCP_TOOL_COUNT) {
      throw new Error(
        `Expected at least ${String(EXPECTED_MCP_TOOL_COUNT)} React MCP tools, got ${String(discovery.discoveredTools.length)}.`
      );
    }
    if (discovery.mountedRootComponentsFound === 0) {
      throw new Error('react_find_components did not find ProxiesPage; hook did not attach before React mounted.');
    }

    await page.evaluate(() => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
      const group = (globalThis as unknown as BrowserEvalGlobal).__dtmcpTestGroup;
      group?.tools.find((tool) => tool.name === 'react_start_profiling')?.execute({ traceName: 'proxy-help' });
    });

    const normHelpName = translate(PROXY_GROUPS_NS, 'metadata.normHelpLabel');
    await proxyGroup.getByRole('button', { name: normHelpName, exact: true }).click();
    await page.getByRole('dialog', { name: normHelpName, exact: true }).waitFor({ state: 'visible' });

    const profileSummary = await page.evaluate(() => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- evaluated inside Chromium page global.
      const group = (globalThis as unknown as BrowserEvalGlobal).__dtmcpTestGroup;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tool returns `{ commits }` per react-devtools-cdt-mcp contract.
      const stopped = group?.tools.find((tool) => tool.name === 'react_stop_profiling')?.execute() as
        | { commits?: number }
        | undefined;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tool returns commit overview rows per react-devtools-cdt-mcp contract.
      const overview = group?.tools
        .find((tool) => tool.name === 'react_get_trace_overview')
        ?.execute({ traceName: 'proxy-help' }) as { componentsChanged?: number }[] | undefined;
      const maxChanged = Array.isArray(overview)
        ? overview.reduce((max, row) => Math.max(max, row.componentsChanged ?? 0), 0)
        : 0;
      return {
        commitsRecorded: stopped?.commits ?? 0,
        mcpChangedComponentsInCommit: maxChanged,
      };
    });

    const directProxiesPageCalls =
      directProxyHelpMeasurement?.signals.functionCalls.components.find((item) => item.component === 'ProxiesPage')
        ?.rawCalls ?? 0;

    const report: ReactMcpEvaluationReport = {
      listenerRegisteredBeforeReact: discovery.mountedRootComponentsFound > 0,
      toolGroupName: discovery.toolGroupName,
      discoveredTools: discovery.discoveredTools,
      mountedRootComponentsFound: discovery.mountedRootComponentsFound,
      proxyHelpCommitOvercount: {
        commitsRecorded: profileSummary.commitsRecorded,
        mcpChangedComponentsInCommit: profileSummary.mcpChangedComponentsInCommit,
        directProxiesPageCalls,
        overcountConfirmed:
          profileSummary.mcpChangedComponentsInCommit > OVERCOUNT_THRESHOLD && directProxiesPageCalls === 0,
      },
    };

    assertSanitizedDiagnostics(report);
    return report;
  } finally {
    await Promise.all([context.close(), server.close()]);
  }
}

async function runBrowserSmokeFailureCheck(
  browser: Browser,
  baseUrl: string
): Promise<{
  readonly cleanPassed: boolean;
  readonly deliberateUnrelatedRenderCaught: boolean;
  readonly caughtMessage: string;
}> {
  const context = await createDeterministicContext(browser);
  const page = await context.newPage();

  try {
    await page.goto(`${baseUrl}/proxies`);
    const proxyGroup = page.getByRole('group', { name: 'proxy', exact: true });
    await proxyGroup.waitFor({ state: 'visible' });
    await setMockStreamPaused(page, true);

    const normHelpName = translate(PROXY_GROUPS_NS, 'metadata.normHelpLabel');
    const helpTrigger = proxyGroup.getByRole('button', { name: normHelpName, exact: true });
    const helpDialog = page.getByRole('dialog', { name: normHelpName, exact: true });
    const expandSidebarButton = page.getByRole('button', {
      name: translate(APP_SIDEBAR_NS, 'nav.expand'),
      exact: true,
    });

    const cleanSmoke = await measureTargetStep({
      page,
      id: 'smoke-clean-proxy-help',
      group: 'proxy-norm',
      interaction: 'pointer',
      locator: helpTrigger,
      target: { role: 'button', name: normHelpName },
      precondition: 'Clean smoke check before seeding unrelated render',
      streamMode: 'paused',
      effectKind: 'disclosure',
      act: async () => {
        await helpTrigger.click();
        await helpDialog.waitFor({ state: 'visible', timeout: EFFECT_TIMEOUT_MS });
      },
      verifyEffect: async () => ({
        effective: await helpDialog.isVisible(),
        summary: 'norm help opened cleanly',
      }),
      boundaries: [{ component: 'AppSidebar', maxRenderPasses: 0, enforce: true }],
    });
    if (cleanSmoke.signals.functionCalls.totalRawCalls === 0) {
      throw new Error('[RENDER SMOKE] Clean smoke action recorded 0 direct component calls; instrumentation inactive.');
    }

    await page.keyboard.press('Escape');
    await helpDialog.waitFor({ state: 'hidden', timeout: EFFECT_TIMEOUT_MS });
    await sleep(SETTLE_PAUSE_MS);

    const collapseSidebarButton = page.getByRole('button', {
      name: translate(APP_SIDEBAR_NS, 'nav.collapse'),
      exact: true,
    });
    let caughtMessage = '';
    try {
      await measureTargetStep({
        page,
        id: 'smoke-seeded-unrelated-render',
        group: 'proxy-norm',
        interaction: 'pointer',
        locator: helpTrigger,
        target: { role: 'button', name: normHelpName },
        precondition: 'Seeded smoke check triggering a genuine unrelated AppSidebar React state update',
        streamMode: 'paused',
        effectKind: 'disclosure',
        act: async () => {
          await helpTrigger.click();
          await helpDialog.waitFor({ state: 'visible', timeout: EFFECT_TIMEOUT_MS });
          await collapseSidebarButton.click();
          await expandSidebarButton.waitFor({ state: 'visible', timeout: EFFECT_TIMEOUT_MS });
        },
        verifyEffect: async () => ({
          effective: await expandSidebarButton.isVisible(),
          summary: 'sidebar collapsed with genuine unrelated AppSidebar state update',
        }),
        boundaries: [{ component: 'AppSidebar', maxRenderPasses: 0, enforce: true }],
      });
    } catch (error) {
      caughtMessage = error instanceof Error ? error.message : String(error);
    }

    const deliberateUnrelatedRenderCaught =
      caughtMessage.includes('[RENDER SCOPE]') &&
      caughtMessage.includes('AppSidebar') &&
      caughtMessage.includes('secondSignal=true');
    if (!deliberateUnrelatedRenderCaught) {
      throw new Error(
        `Smoke check failed: genuine unrelated AppSidebar render did not fail with secondSignal=true (got: ${caughtMessage}).`
      );
    }

    return {
      cleanPassed: true,
      deliberateUnrelatedRenderCaught,
      caughtMessage,
    };
  } finally {
    await context.close();
  }
}

function matchesScenarioFilter(group: ScenarioGroup, filter: string | null): boolean {
  if (filter === null) {
    return true;
  }
  return group === filter || group.includes(filter);
}

function printHumanSummary(report: RenderMeasurementReport): void {
  console.log(
    `[RENDER PROBE] Measured ${String(report.actions.length)} actions at ${report.viewport.width}x${report.viewport.height}`
  );
  for (const action of report.actions) {
    const nameOccurrences = new Map<string, number>();
    for (const item of action.signals.functionCalls.components) {
      nameOccurrences.set(item.component, (nameOccurrences.get(item.component) ?? 0) + 1);
    }
    const topCalls = action.signals.functionCalls.components
      .slice(0, TOP_COMPONENTS_LIMIT)
      .map((entry) => {
        const label =
          (nameOccurrences.get(entry.component) ?? 0) > 1 ? `${entry.file}#${entry.component}` : entry.component;
        return `${label}:${String(entry.rawCalls)}(${String(entry.normalizedPasses)}p)`;
      })
      .join(', ');
    const confirmedUnexpected = action.unexpectedCalls
      .filter((entry) => entry.confirmedBySecondSignal)
      .map(
        (entry) =>
          `${entry.component}[calls=${String(entry.rawCalls)},commits=${String(entry.committedRenders)},inst=${String(entry.uniqueInstances)}]`
      )
      .join(', ');

    console.log(
      `  - ${action.id} [${action.interaction}] route=${action.route.before} calls=${String(action.signals.functionCalls.totalRawCalls)} commits=${String(action.signals.commits.commitCount)} fibers=${String(action.signals.commits.totalCommittedFibers)} dom=${String(action.signals.domChanges.mutationRecords)} draftWrites=${String(action.draftTransitions.writeCount)} portalFocusExit=${String(action.observedEffect.leftFormToPortal)}`
    );
    if (topCalls !== '') {
      console.log(`      topCalls: ${topCalls}`);
    }
    if (confirmedUnexpected !== '') {
      console.log(`      confirmedUnexpected: ${confirmedUnexpected}`);
    }
  }

  if (report.reactMcpEvaluation !== undefined) {
    const mcp = report.reactMcpEvaluation;
    console.log(
      `[REACT MCP] listenerBeforeReact=${String(mcp.listenerRegisteredBeforeReact)} tools=${String(mcp.discoveredTools.length)} proxyHelpMcpFibers=${String(mcp.proxyHelpCommitOvercount.mcpChangedComponentsInCommit)} directProxiesPageCalls=${String(mcp.proxyHelpCommitOvercount.directProxiesPageCalls)} overcountConfirmed=${String(mcp.proxyHelpCommitOvercount.overcountConfirmed)}`
    );
  }

  if (report.smokeCheck !== undefined) {
    console.log(
      `[RENDER SMOKE] cleanPassed=${String(report.smokeCheck.cleanPassed)} deliberateUnrelatedRenderCaught=${String(report.smokeCheck.deliberateUnrelatedRenderCaught)}`
    );
  }
}

async function main(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(ARGV_START_INDEX));
  const [browser, { server, baseUrl }] = await Promise.all([
    chromium.launch({ headless: true }),
    startProbeDevServer('render-probe'),
  ]);

  try {
    const actions: ActionMeasurement[] = [];

    if (matchesScenarioFilter('controls', options.scenarioFilter)) {
      actions.push(...(await runControlScenarios(browser, baseUrl)));
    }
    if (matchesScenarioFilter('proxy-norm', options.scenarioFilter)) {
      actions.push(...(await runProxyNormScenarios(browser, baseUrl)));
    }
    if (matchesScenarioFilter('node-form', options.scenarioFilter)) {
      actions.push(...(await runNodeFormScenarios(browser, baseUrl)));
    }
    if (matchesScenarioFilter('list-search', options.scenarioFilter)) {
      actions.push(...(await runListSearchScenarios(browser, baseUrl)));
    }
    if (matchesScenarioFilter('raw-json', options.scenarioFilter)) {
      actions.push(...(await runRawJsonScenarios(browser, baseUrl)));
    }

    const filteredActions =
      options.scenarioFilter === null
        ? actions
        : actions.filter(
            (action) => action.group === options.scenarioFilter || action.id.includes(options.scenarioFilter ?? '')
          );

    if (filteredActions.length === 0) {
      throw new Error(`No scenarios matched --scenario ${String(options.scenarioFilter)}`);
    }

    const proxyHelpAction = actions.find((item) => item.id === 'proxy-norm-help-pointer');
    const reactMcpEvaluation = options.verifyReactMcp
      ? await verifyReactDevtoolsMcpInChrome(browser, proxyHelpAction)
      : undefined;
    const smokeCheck = options.smoke ? await runBrowserSmokeFailureCheck(browser, baseUrl) : undefined;

    const report: RenderMeasurementReport = {
      generatedAt: new Date().toISOString(),
      viewport: DESKTOP_VIEWPORT,
      actions: filteredActions,
      ...(reactMcpEvaluation === undefined ? {} : { reactMcpEvaluation }),
      ...(smokeCheck === undefined ? {} : { smokeCheck }),
    };

    assertSanitizedDiagnostics(report);
    printHumanSummary(report);

    if (options.outPath !== null) {
      writeFileSync(options.outPath, `${JSON.stringify(report, null, JSON_INDENT)}\n`, 'utf8');
      console.log(`[RENDER PROBE] Wrote sanitized report to ${options.outPath}`);
    }
  } finally {
    await Promise.all([server.close(), browser.close()]);
  }
}

if (import.meta.main) {
  await main();
}
