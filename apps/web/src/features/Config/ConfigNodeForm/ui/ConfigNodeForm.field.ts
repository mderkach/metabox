import { type ReactNode } from 'react';

import type { FieldPlan } from '@entities/Config';

export interface NodeFieldProps {
  field: FieldPlan;
  /** Field path from the node root, dotted. */
  name: string;
  /** Group fields already assembled by the renderer. */
  children?: ReactNode;
}
