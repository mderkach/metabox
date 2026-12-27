import { create, type StateCreator } from 'zustand';
import { devtools } from 'zustand/middleware';

/** Shared store middleware (`devtools` only; immer is omitted to avoid proxy overhead on large stream snapshots). */
type Middlewares = [['zustand/devtools', never]];

/** Creates a named Zustand store with shared `devtools` middleware (`name` appears in Redux DevTools). */
export function stateCreator<T extends object>(initializer: StateCreator<T, Middlewares>, name: string) {
  return create<T>()(devtools(initializer, { name, enabled: import.meta.env.DEV }));
}
