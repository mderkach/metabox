declare module 'react-devtools-cdt-mcp' {
  export interface ReactDevtoolsMcpTool {
    readonly name: string;
    readonly description: string;
    readonly inputSchema: Record<string, unknown>;
    execute: (args?: Record<string, unknown>) => unknown;
  }

  export interface ReactDevtoolsMcpToolGroup {
    readonly name: string;
    readonly description: string;
    readonly tools: readonly ReactDevtoolsMcpTool[];
  }

  export interface ReactDevtoolsMcpRegistration {
    readonly facade: unknown;
    unregister: () => void;
  }

  export function register(target?: object): ReactDevtoolsMcpRegistration;
  export function buildToolGroup(tools: unknown): ReactDevtoolsMcpToolGroup;
}
