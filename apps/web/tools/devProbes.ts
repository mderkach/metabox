import path from 'node:path';

import type { Plugin } from 'vite';

export const FORBIDDEN_PROD_PROBE_TOKENS = [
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
] as const;

const SCAN_ENTRY = '/dev/scan.ts';
const REACT_MCP_ENTRY = '/dev/reactMcp.ts';
const RENDER_PROBE_ENTRY = '/dev/renderProbe.ts';
const COMPONENT_NAME_PATTERN = /^[A-Z][A-Za-z0-9_$]*$/;
const WRAPPER_CALLEES = new Set(['memo', 'forwardRef']);

export interface DevProbeEnv {
  readonly METABOX_SCAN?: string | undefined;
  readonly METABOX_REACT_MCP?: string | undefined;
  readonly METABOX_RENDER_PROBE?: string | undefined;
}

interface AstNode {
  type: string;
  start: number;
  end: number;
  id?: AstNode | null;
  name?: string;
  body?: AstNode | AstNode[] | null;
  declaration?: AstNode | null;
  declarations?: AstNode[];
  init?: AstNode | null;
  callee?: AstNode | null;
  property?: AstNode | null;
  arguments?: AstNode[];
  right?: AstNode | null;
  expressions?: AstNode[];
}

export type ParseAst = (code: string) => AstNode;

/**
 * Rejects dev-server launches that request more than one React DevTools hook owner at once.
 */
export function assertExclusiveDevProbes(env: DevProbeEnv = process.env): void {
  const enabled: string[] = [];
  if (env.METABOX_SCAN === '1') {
    enabled.push('METABOX_SCAN=1');
  }
  if (env.METABOX_REACT_MCP === '1') {
    enabled.push('METABOX_REACT_MCP=1');
  }
  if (env.METABOX_RENDER_PROBE === '1') {
    enabled.push('METABOX_RENDER_PROBE=1');
  }
  if (enabled.length > 1) {
    throw new Error(
      `[DEV PROBE] Conflicting React DevTools probes enabled together (${enabled.join(', ')}); enable at most one.`
    );
  }
}

function createHeadPrependEntryPlugin(pluginName: string, entryPath: string): Plugin {
  return {
    name: pluginName,
    apply: 'serve',
    transformIndexHtml: {
      // Runs after @vitejs/plugin-react injects its preamble so `head-prepend` places the
      // DevTools hook script ahead of Fast Refresh and React in document evaluation order.
      order: 'post',
      handler: () => [
        {
          tag: 'script',
          attrs: { type: 'module', src: entryPath },
          injectTo: 'head-prepend',
        },
      ],
    },
  };
}

export function metaboxScan(env: DevProbeEnv = process.env): Plugin | false {
  assertExclusiveDevProbes(env);
  if (env.METABOX_SCAN !== '1') {
    return false;
  }
  return createHeadPrependEntryPlugin('metabox-scan', SCAN_ENTRY);
}

export function metaboxReactMcp(env: DevProbeEnv = process.env): Plugin | false {
  assertExclusiveDevProbes(env);
  if (env.METABOX_REACT_MCP !== '1') {
    return false;
  }
  return createHeadPrependEntryPlugin('metabox-react-mcp', REACT_MCP_ENTRY);
}

function isWrapperCalleeTarget(callee: AstNode | null | undefined): boolean {
  if (callee === null || callee === undefined) {
    return false;
  }
  if (callee.type === 'Identifier') {
    return typeof callee.name === 'string' && WRAPPER_CALLEES.has(callee.name);
  }
  if (callee.type === 'MemberExpression' && callee.property?.type === 'Identifier') {
    return typeof callee.property.name === 'string' && WRAPPER_CALLEES.has(callee.property.name);
  }
  if (callee.type === 'SequenceExpression' && Array.isArray(callee.expressions)) {
    const tail: AstNode | undefined = callee.expressions.at(-1);
    return isWrapperCalleeTarget(tail);
  }
  return false;
}

function isWrapperCall(node: AstNode): boolean {
  return node.type === 'CallExpression' && isWrapperCalleeTarget(node.callee);
}

function unwrapComponentFunction(node: AstNode | null | undefined): AstNode | null {
  if (node === null || node === undefined) {
    return null;
  }
  if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
    return node;
  }
  if (node.type === 'AssignmentExpression') {
    return unwrapComponentFunction(node.right);
  }
  if (isWrapperCall(node) && Array.isArray(node.arguments)) {
    const firstArg: AstNode | undefined = node.arguments[0];
    return unwrapComponentFunction(firstArg);
  }
  return null;
}

interface ComponentEdit {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

function buildCallStatement(componentName: string, relativeFile: string): string {
  return `globalThis.__metaboxRenderProbe?.recordCall(${JSON.stringify(componentName)},${JSON.stringify(relativeFile)});`;
}

function collectFunctionEdit(
  fnNode: AstNode,
  componentName: string,
  relativeFile: string,
  code: string
): ComponentEdit | null {
  const body = fnNode.body;
  if (body === null || body === undefined || Array.isArray(body)) {
    return null;
  }
  const callExpr = buildCallStatement(componentName, relativeFile);
  if (body.type === 'BlockStatement') {
    const bodySource = code.slice(body.start, body.end);
    if (bodySource.includes(callExpr)) {
      return null;
    }
    const insertAt = body.start + 1;
    return {
      start: insertAt,
      end: insertAt,
      replacement: callExpr,
    };
  }
  const exprSource = code.slice(body.start, body.end);
  if (exprSource.includes(callExpr.slice(0, -1))) {
    return null;
  }
  return {
    start: body.start,
    end: body.end,
    replacement: `(${callExpr.slice(0, -1)},${exprSource})`,
  };
}

function shouldInstrumentModule(cleanId: string, srcRoot: string): string | null {
  if (!cleanId.endsWith('.tsx') || cleanId.endsWith('.test.tsx') || cleanId.endsWith('.spec.tsx')) {
    return null;
  }
  const resolved = path.resolve(cleanId);
  const relative = path.relative(srcRoot, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }
  const normalized = relative.split(path.sep).join('/');
  if (normalized.startsWith('test/') || normalized.includes('/__tests__/')) {
    return null;
  }
  return normalized;
}

/**
 * Injects single-line direct call counters into top-level React component bodies without
 * changing line numbers, props, hooks or production builds.
 */
export function instrumentComponentCalls(code: string, relativeFile: string, parse: ParseAst): string | null {
  const program = parse(code);
  if (!Array.isArray(program.body)) {
    return null;
  }

  const edits: ComponentEdit[] = [];

  function inspectStatement(statement: AstNode): void {
    if (statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration') {
      if (statement.declaration !== null && statement.declaration !== undefined) {
        inspectStatement(statement.declaration);
      }
      return;
    }

    if (statement.type === 'FunctionDeclaration') {
      const name = statement.id?.name;
      if (typeof name === 'string' && COMPONENT_NAME_PATTERN.test(name)) {
        const edit = collectFunctionEdit(statement, name, relativeFile, code);
        if (edit !== null) {
          edits.push(edit);
        }
      }
      return;
    }

    if (statement.type === 'VariableDeclaration' && Array.isArray(statement.declarations)) {
      for (const declarator of statement.declarations) {
        const varName = declarator.id?.type === 'Identifier' ? declarator.id.name : undefined;
        if (typeof varName !== 'string' || !COMPONENT_NAME_PATTERN.test(varName)) {
          continue;
        }
        const fnNode = unwrapComponentFunction(declarator.init);
        if (fnNode === null) {
          continue;
        }
        const fnName = typeof fnNode.id?.name === 'string' && fnNode.id.name !== '' ? fnNode.id.name : varName;
        const edit = collectFunctionEdit(fnNode, fnName, relativeFile, code);
        if (edit !== null) {
          edits.push(edit);
        }
      }
    }
  }

  for (const statement of program.body) {
    inspectStatement(statement);
  }

  if (edits.length === 0) {
    return null;
  }

  edits.sort((first, second) => second.start - first.start);
  let output = code;
  for (const edit of edits) {
    output = `${output.slice(0, edit.start)}${edit.replacement}${output.slice(edit.end)}`;
  }
  return output;
}

export function metaboxRenderProbe(rootDir: string, env: DevProbeEnv = process.env): Plugin | false {
  assertExclusiveDevProbes(env);
  if (env.METABOX_RENDER_PROBE !== '1') {
    return false;
  }

  const srcRoot = path.resolve(rootDir, 'src');
  const htmlPlugin = createHeadPrependEntryPlugin('metabox-render-probe', RENDER_PROBE_ENTRY);

  return {
    ...htmlPlugin,
    enforce: 'post',
    transform(code, id) {
      const queryIndex = id.indexOf('?');
      const cleanId = queryIndex === -1 ? id : id.slice(0, queryIndex);
      const relativeFile = shouldInstrumentModule(cleanId, srcRoot);
      if (relativeFile === null) {
        return null;
      }
      const transformed = instrumentComponentCalls(code, relativeFile, (source) => {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Vite's ESTree Program root conforms to AstNode.
        return this.parse(source) as unknown as AstNode;
      });
      if (transformed === null) {
        return null;
      }
      return { code: transformed, map: null };
    },
  };
}
