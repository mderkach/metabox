import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

import { parseAst } from 'vite';
import { describe, expect, it } from 'vitest';

import { assertDevProbeHookSlot, DEV_PROBE, type ProbeGlobalSlot } from '../dev/hookGuard.ts';
import {
  assertExclusiveDevProbes,
  instrumentComponentCalls,
  metaboxReactMcp,
  metaboxRenderProbe,
  metaboxScan,
  type ParseAst,
} from './devProbes.ts';
import { runVerifiedTargetAction, verifyInteractiveTarget, type VerifiedTargetHandle } from './renderTargetGuard.ts';

const WEB_ROOT = path.resolve(import.meta.dirname, '..');
const SRC_ROOT = path.join(WEB_ROOT, 'src');
const INDEX_HTML = path.join(WEB_ROOT, 'index.html');
const DIST_ROOT = path.join(WEB_ROOT, 'dist');

const FORBIDDEN_PROD_PATTERNS = [
  'react-scan',
  'bippy',
  'react-devtools-cdt-mcp',
  'devtoolstooldiscovery',
  '__metaboxScan',
  '__metaboxReactMcp',
  '__metaboxRenderProbe',
  '/dev/scan',
  '/dev/reactMcp',
  '/dev/renderProbe',
];

function* walkFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkFiles(full);
    } else if (entry.isFile()) {
      yield full;
    }
  }
}

const parseEstree: ParseAst = (code: string) => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Vite's ESTree Program root conforms to AstNode.
  return parseAst(code) as unknown as ReturnType<ParseAst>;
};

function createFakeTarget(
  overrides: Partial<{
    count: number;
    visible: boolean;
    enabled: boolean;
    ariaDisabled: string | null;
  }> = {}
): VerifiedTargetHandle {
  const { count = 1, visible = true, enabled = true, ariaDisabled = null } = overrides;
  return {
    count: () => count,
    isVisible: () => visible,
    isEnabled: () => enabled,
    getAttribute: (name: string) => (name === 'aria-disabled' ? ariaDisabled : null),
  };
}

describe('dev probe configuration and hook isolation', () => {
  it('allows at most one dev probe environment flag at a time', () => {
    expect(() => {
      assertExclusiveDevProbes({});
    }).not.toThrow();
    expect(() => {
      assertExclusiveDevProbes({ METABOX_SCAN: '1' });
    }).not.toThrow();
    expect(() => {
      assertExclusiveDevProbes({ METABOX_REACT_MCP: '1' });
    }).not.toThrow();
    expect(() => {
      assertExclusiveDevProbes({ METABOX_RENDER_PROBE: '1' });
    }).not.toThrow();

    expect(() => {
      assertExclusiveDevProbes({ METABOX_SCAN: '1', METABOX_REACT_MCP: '1' });
    }).toThrow(/Conflicting/);
    expect(() => {
      assertExclusiveDevProbes({ METABOX_SCAN: '1', METABOX_RENDER_PROBE: '1' });
    }).toThrow(/Conflicting/);
    expect(() => {
      assertExclusiveDevProbes({ METABOX_REACT_MCP: '1', METABOX_RENDER_PROBE: '1' });
    }).toThrow(/Conflicting/);
  });

  it('restricts every dev probe Vite plugin to serve mode and prepends before React scripts', () => {
    const PROBE_PLUGIN_COUNT = 3;
    const scanPlugin = metaboxScan({ METABOX_SCAN: '1' });
    const mcpPlugin = metaboxReactMcp({ METABOX_REACT_MCP: '1' });
    const probePlugin = metaboxRenderProbe(WEB_ROOT, { METABOX_RENDER_PROBE: '1' });

    expect(metaboxScan({})).toBe(false);
    expect(metaboxReactMcp({})).toBe(false);
    expect(metaboxRenderProbe(WEB_ROOT, {})).toBe(false);

    const activePlugins = [scanPlugin, mcpPlugin, probePlugin].filter((plugin) => plugin !== false);
    expect(activePlugins).toHaveLength(PROBE_PLUGIN_COUNT);
    for (const plugin of activePlugins) {
      expect(plugin.apply).toBe('serve');
      const order =
        typeof plugin.transformIndexHtml === 'object' && 'order' in plugin.transformIndexHtml
          ? plugin.transformIndexHtml.order
          : null;
      expect(order).toBe('post');
    }
  });

  it('rejects conflicting browser hooks and late registration after React starts', () => {
    const cleanSlot: ProbeGlobalSlot = {};
    assertDevProbeHookSlot(DEV_PROBE.ReactMcp, cleanSlot);
    expect(cleanSlot.__metaboxActiveDevProbe).toBe(DEV_PROBE.ReactMcp);
    expect(() => {
      assertDevProbeHookSlot(DEV_PROBE.Scan, cleanSlot);
    }).toThrow(/already active/);

    const withMountedRenderer: ProbeGlobalSlot = {
      __REACT_DEVTOOLS_GLOBAL_HOOK__: { renderers: new Map([[1, {}]]) },
    };
    expect(() => {
      assertDevProbeHookSlot(DEV_PROBE.RenderProbe, withMountedRenderer);
    }).toThrow(/React initialized a renderer before/);

    const withBippyHook: ProbeGlobalSlot = {
      __REACT_DEVTOOLS_GLOBAL_HOOK__: { _instrumentationSource: 'bippy-0.6.1' },
    };
    expect(() => {
      assertDevProbeHookSlot(DEV_PROBE.ReactMcp, withBippyHook);
    }).toThrow(/bippy-0.6.1/);

    const withExtensionHook: ProbeGlobalSlot = {
      __REACT_DEVTOOLS_GLOBAL_HOOK__: {},
    };
    expect(() => {
      assertDevProbeHookSlot(DEV_PROBE.ReactMcp, withExtensionHook);
    }).toThrow(/existing/);

    const withLockedHook: ProbeGlobalSlot = {};
    Object.defineProperty(withLockedHook, '__REACT_DEVTOOLS_GLOBAL_HOOK__', {
      configurable: false,
      value: {},
    });
    expect(() => {
      assertDevProbeHookSlot(DEV_PROBE.Scan, withLockedHook);
    }).toThrow(/non-configurable/);
  });

  it('instruments top-level React components while preserving line numbers and skipping helpers', () => {
    const source = [
      'function formatDelay(ms) {',
      '  return `${ms} ms`;',
      '}',
      'export function ProxiesPage() {',
      '  return _jsx("div", { children: formatDelay(10) });',
      '}',
      'function TileProto({ name }) {',
      '  return _jsx("span", { children: name });',
      '}',
      'export const Tile = memo(TileProto);',
      'export const InlineBadge = memo(_c = ({ label }) => _jsx("b", { children: label }));',
    ].join('\n');

    const instrumented = instrumentComponentCalls(source, 'pages/Proxies/ui/ProxiesPage.tsx', parseEstree);
    expect(instrumented).not.toBeNull();
    expect(instrumented?.split('\n').length).toBe(source.split('\n').length);
    expect(instrumented).toContain('recordCall("ProxiesPage","pages/Proxies/ui/ProxiesPage.tsx")');
    expect(instrumented).toContain('recordCall("TileProto","pages/Proxies/ui/ProxiesPage.tsx")');
    expect(instrumented).toContain('recordCall("InlineBadge","pages/Proxies/ui/ProxiesPage.tsx")');
    expect(instrumented).not.toContain('recordCall("formatDelay"');
  });

  it('keeps application source and built production output free of every dev probe', () => {
    const html = readFileSync(INDEX_HTML, 'utf8');
    for (const token of FORBIDDEN_PROD_PATTERNS) {
      expect(html).not.toContain(token);
    }

    for (const file of walkFiles(SRC_ROOT)) {
      if (!file.endsWith('.ts') && !file.endsWith('.tsx')) {
        continue;
      }
      const content = readFileSync(file, 'utf8');
      for (const token of FORBIDDEN_PROD_PATTERNS) {
        expect(content, `${path.relative(WEB_ROOT, file)} must not reference ${token}`).not.toContain(token);
      }
    }

    const distFiles = existsSync(DIST_ROOT)
      ? [...walkFiles(DIST_ROOT)].filter((file) => file.endsWith('.js') || file.endsWith('.html'))
      : [];
    for (const file of distFiles) {
      const content = readFileSync(file, 'utf8');
      for (const token of FORBIDDEN_PROD_PATTERNS) {
        expect(content, `built dist/${path.relative(DIST_ROOT, file)} must not contain ${token}`).not.toContain(token);
      }
    }
  });
});

describe('render measurement target guard', () => {
  const descriptor = { role: 'button', name: 'Help for Name' };
  const AMBIGUOUS_COUNT = 2;

  it('fails missing, ambiguous, hidden, disabled and ineffective targets', async () => {
    await expect(verifyInteractiveTarget(createFakeTarget({ count: 0 }), descriptor)).rejects.toThrow(/Missing target/);
    await expect(verifyInteractiveTarget(createFakeTarget({ count: AMBIGUOUS_COUNT }), descriptor)).rejects.toThrow(
      /Ambiguous target/
    );
    await expect(verifyInteractiveTarget(createFakeTarget({ visible: false }), descriptor)).rejects.toThrow(
      /Hidden target/
    );
    await expect(verifyInteractiveTarget(createFakeTarget({ enabled: false }), descriptor)).rejects.toThrow(
      /Disabled target/
    );
    await expect(verifyInteractiveTarget(createFakeTarget({ ariaDisabled: 'true' }), descriptor)).rejects.toThrow(
      /Disabled target/
    );

    await expect(
      runVerifiedTargetAction(
        createFakeTarget(),
        descriptor,
        () => {},
        () => ({ effective: false, summary: 'popover remained closed' })
      )
    ).rejects.toThrow(/Ineffective action/);
  });
});
