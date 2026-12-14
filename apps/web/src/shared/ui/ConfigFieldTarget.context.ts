import { createContext } from 'react';

export type ResolvedConfigFieldTarget =
  | {
      readonly kind: 'form';
      readonly open: () => void;
    }
  | {
      readonly kind: 'json';
      readonly open: () => void;
    }
  | {
      readonly kind: 'link';
      readonly to: '/config/raw';
      readonly search?: Record<string, unknown>;
    };

export interface ConfigFieldTargetResolver {
  readonly resolveTarget: (targetPath: string, sourcePath?: string) => ResolvedConfigFieldTarget | null;
}

export const ConfigFieldTargetContext = createContext<ConfigFieldTargetResolver | null>(null);
