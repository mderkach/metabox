import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  assertEnforcedBoundaries,
  assertInstrumentationAlive,
  assertSanitizedDiagnostics,
  installRenderProbe,
  type DraftSnapshot,
  type ProbeTargetGlobal,
  type RenderProbeController,
} from '../dev/renderProbeCore.ts';

const CANARY_UUID = '99999999-aaaa-4bbb-8ccc-dddddddddddd';
const CANARY_BEARER = 'Bearer secret-canary-token-42';
const CANARY_CONFIG_SNIPPET = '"public_key": "SECRET_REALITY_KEY_VALUE"';
const SIBLING_ROW_COUNT = 20;
const STRICT_MODE_CALLS_PER_PASS = 2;

describe('render probe multi-signal smoke suite', () => {
  let dom: JSDOM;
  let probe: RenderProbeController;
  let ReactModule: typeof import('react');
  let ReactDomClient: typeof import('react-dom/client');
  let ReactDomTestUtils: { act: (callback: () => void | Promise<void>) => Promise<void> };

  beforeAll(async () => {
    dom = new JSDOM('<!doctype html><html><body><div id="root"></div><div id="portal"></div></body></html>', {
      url: 'http://localhost/',
    });

    Object.assign(globalThis, {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      HTMLInputElement: dom.window.HTMLInputElement,
      MutationObserver: dom.window.MutationObserver,
      IS_REACT_ACT_ENVIRONMENT: true,
    });

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- JSDOM populates document and MutationObserver on globalThis above.
    probe = installRenderProbe(globalThis as unknown as ProbeTargetGlobal);
    ReactModule = await import('react');
    ReactDomClient = await import('react-dom/client');
    ReactDomTestUtils = { act: ReactModule.act };
  });

  afterAll(() => {
    dom.window.close();
  });

  it('passes when unrelated sibling stays idle and fails on a deliberate unrelated sibling render', async () => {
    const { StrictMode, memo, useState } = ReactModule;
    let triggerEditorUpdate: ((next: string) => void) | null = null;
    let triggerDeliberateUnrelatedRender: (() => void) | null = null;

    function MemoRowProto({ index, secret }: { index: number; secret: string }) {
      probe.recordCall('MemoRowProto', 'fixtures/MemoRow.tsx');
      return ReactModule.createElement('li', { 'data-secret-len': secret.length }, `Row ${String(index)}`);
    }
    const MemoRow = memo(MemoRowProto);

    function UnrelatedSiblingProto({ token }: { token: string }) {
      probe.recordCall('UnrelatedSiblingProto', 'fixtures/UnrelatedSibling.tsx');
      const [tick, setTick] = useState(0);
      triggerDeliberateUnrelatedRender = () => {
        setTick((current) => current + 1);
      };
      return ReactModule.createElement('aside', { 'data-token-len': token.length }, `Sidebar ${String(tick)}`);
    }
    const UnrelatedSibling = memo(UnrelatedSiblingProto);

    function LocalFieldEditor({ initialSecret }: { initialSecret: string }) {
      probe.recordCall('LocalFieldEditor', 'fixtures/LocalFieldEditor.tsx');
      const [value, setValue] = useState(initialSecret);
      triggerEditorUpdate = setValue;
      return ReactModule.createElement(
        'form',
        null,
        ReactModule.createElement('label', { htmlFor: 'node-name-field' }, 'Name'),
        ReactModule.createElement('input', {
          id: 'node-name-field',
          value,
          onChange: (event: { target: { value: string } }) => {
            setValue(event.target.value);
          },
        })
      );
    }

    function HarnessRoot() {
      probe.recordCall('HarnessRoot', 'fixtures/HarnessRoot.tsx');
      const rows = Array.from({ length: SIBLING_ROW_COUNT }, (_, idx) =>
        ReactModule.createElement(MemoRow, { key: idx, index: idx, secret: CANARY_UUID })
      );
      return ReactModule.createElement(
        StrictMode,
        null,
        ReactModule.createElement(UnrelatedSibling, { token: CANARY_BEARER }),
        ReactModule.createElement(LocalFieldEditor, { initialSecret: CANARY_CONFIG_SNIPPET }),
        ReactModule.createElement('ul', null, ...rows)
      );
    }

    let draftSnapshot: DraftSnapshot = { hasTextDraft: false, listDraftCount: 0, revision: 0 };
    const draftListeners = new Set<(next: DraftSnapshot, previous: DraftSnapshot) => void>();
    probe.setDraftStore({
      read: () => draftSnapshot,
      subscribe: (listener) => {
        draftListeners.add(listener);
        return () => {
          draftListeners.delete(listener);
        };
      },
    });

    function updateDraft(next: DraftSnapshot) {
      const previous = draftSnapshot;
      draftSnapshot = next;
      for (const listener of draftListeners) {
        listener(next, previous);
      }
    }

    const container = dom.window.document.getElementById('root');
    if (container === null) {
      throw new Error('Missing #root in JSDOM fixture.');
    }
    const root = ReactDomClient.createRoot(container);

    await ReactDomTestUtils.act(() => {
      root.render(ReactModule.createElement(HarnessRoot));
    });

    probe.startWindow();
    await ReactDomTestUtils.act(() => {
      triggerEditorUpdate?.(`${CANARY_CONFIG_SNIPPET}-edited`);
      updateDraft({ hasTextDraft: true, listDraftCount: 0, revision: 0 });
    });
    const cleanResult = probe.stopWindow([
      { component: 'UnrelatedSiblingProto', maxRenderPasses: 0, enforce: true },
      { component: 'MemoRowProto', maxRenderPasses: 0, maxUniqueInstances: 0, enforce: true },
    ]);

    expect(cleanResult.environment.strictMode).toBe(true);
    expect(cleanResult.environment.strictModeCallMultiplier).toBe(STRICT_MODE_CALLS_PER_PASS);
    expect(cleanResult.draftTransitions).toEqual({
      beforeDirty: false,
      afterDirty: true,
      writeCount: 1,
      revisionDelta: 0,
      steps: ['clean->dirty'],
    });
    expect(cleanResult.signals.commits.commitCount).toBe(1);
    expect(cleanResult.signals.domChanges.mutationRecords).toBeGreaterThan(0);

    const localCalls = cleanResult.signals.functionCalls.components.find(
      (entry) => entry.component === 'LocalFieldEditor'
    );
    expect(localCalls?.rawCalls).toBe(STRICT_MODE_CALLS_PER_PASS);
    expect(localCalls?.normalizedPasses).toBe(1);

    expect(cleanResult.signals.commits.components.find((entry) => entry.component === 'MemoRowProto')).toBeUndefined();
    expect(() => {
      assertEnforcedBoundaries('clean-local-edit', cleanResult);
    }).not.toThrow();
    expect(() => {
      assertSanitizedDiagnostics(cleanResult, [CANARY_UUID, CANARY_BEARER, CANARY_CONFIG_SNIPPET]);
    }).not.toThrow();

    probe.startWindow();
    await ReactDomTestUtils.act(() => {
      triggerEditorUpdate?.(`${CANARY_CONFIG_SNIPPET}-edited-2`);
      triggerDeliberateUnrelatedRender?.();
    });
    const seededFailureResult = probe.stopWindow([
      { component: 'UnrelatedSiblingProto', maxRenderPasses: 0, enforce: true },
    ]);

    const violation = seededFailureResult.unexpectedCalls.find((entry) => entry.component === 'UnrelatedSiblingProto');
    expect(violation).toBeDefined();
    expect(violation?.confirmedBySecondSignal).toBe(true);
    expect(violation?.rawCalls).toBe(STRICT_MODE_CALLS_PER_PASS);
    expect(violation?.committedRenders).toBe(1);
    expect(violation?.uniqueInstances).toBe(1);

    expect(() => {
      assertEnforcedBoundaries('deliberate-unrelated-render', seededFailureResult);
    }).toThrow(
      /\[RENDER SCOPE\] deliberate-unrelated-render: unexpected boundary render in UnrelatedSiblingProto .*secondSignal=true/
    );
    expect(() => {
      assertSanitizedDiagnostics(seededFailureResult, [CANARY_UUID, CANARY_BEARER, CANARY_CONFIG_SNIPPET]);
    }).not.toThrow();

    await ReactDomTestUtils.act(() => {
      root.unmount();
    });
  });

  it('records form-to-portal focus transitions and rejects leaked secrets in diagnostics', () => {
    const appRoot = dom.window.document.getElementById('root');
    const portalRoot = dom.window.document.getElementById('portal');
    if (appRoot === null || portalRoot === null) {
      throw new Error('Missing fixture roots.');
    }

    appRoot.innerHTML =
      '<form><label for="field-tag">Name</label><input id="field-tag" value="secret-node-value" /><button type="button" aria-label="Help for Name">?</button></form>';
    portalRoot.innerHTML = '<button id="portal-close" type="button" aria-label="Close help">X</button>';

    const input = dom.window.document.getElementById('field-tag');
    const trigger = appRoot.querySelector('button[aria-label="Help for Name"]');
    const portalClose = dom.window.document.getElementById('portal-close');
    if (input === null || trigger === null || portalClose === null) {
      throw new Error('Missing fixture controls.');
    }

    probe.startWindow();
    trigger.click();
    const syntheticResult = probe.stopWindow();
    expect(syntheticResult.leftFormToPortal).toBe(false);

    input.focus();
    probe.startWindow();
    portalClose.focus();
    const realFocusResult = probe.stopWindow();

    expect(realFocusResult.leftFormToPortal).toBe(true);
    expect(realFocusResult.focusTransitions[0]?.from).toEqual({
      role: 'textbox',
      name: 'Name',
      insideForm: true,
      inPortal: false,
    });
    expect(realFocusResult.focusTransitions[0]?.to).toEqual({
      role: 'button',
      name: 'Close help',
      insideForm: false,
      inPortal: true,
    });
    expect(() => {
      assertSanitizedDiagnostics(realFocusResult, ['secret-node-value']);
    }).not.toThrow();

    expect(() => {
      assertSanitizedDiagnostics({ leaked: CANARY_UUID });
    }).toThrow(/uuid-credential/);
    expect(() => {
      assertSanitizedDiagnostics({ leaked: 'REDACTED' });
    }).toThrow(/redacted-placeholder/);
    expect(() => {
      assertSanitizedDiagnostics({ leaked: 'my-secret' }, ['my-secret']);
    }).toThrow(/Canary secret/);
  });

  it('fails instrumentation liveness when React commits occur with zero recorded component calls', async () => {
    const { useState } = ReactModule;
    let bump: (() => void) | null = null;

    function UninstrumentedCounter() {
      const [count, setCount] = useState(0);
      bump = () => {
        setCount((value) => value + 1);
      };
      return ReactModule.createElement('button', { type: 'button' }, String(count));
    }

    const container = dom.window.document.getElementById('root');
    if (container === null) {
      throw new Error('Missing #root in JSDOM fixture.');
    }
    const root = ReactDomClient.createRoot(container);

    await ReactDomTestUtils.act(() => {
      root.render(ReactModule.createElement(UninstrumentedCounter));
    });

    probe.startWindow();
    await ReactDomTestUtils.act(() => {
      bump?.();
    });
    const result = probe.stopWindow();

    expect(result.signals.commits.commitCount).toBe(1);
    expect(result.signals.functionCalls.totalRawCalls).toBe(0);
    expect(() => {
      assertInstrumentationAlive('disabled-transform-check', result);
    }).toThrow(/0 direct component calls/);

    await ReactDomTestUtils.act(() => {
      root.unmount();
    });
  });
});
