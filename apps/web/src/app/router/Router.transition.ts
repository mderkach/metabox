import type { ParsedLocation } from '@tanstack/react-router';

import { pickActiveNav } from '@widgets/AppSidebar';

import { getSidebarNavigation } from './Router.sidebar';

/**
 * Transition types between screens. They are read by
 * `:active-view-transition-type()` in `app/styles/index.css`, which also holds
 * the animation itself.
 */
export const PAGE_TRANSITION = {
  Forward: 'page-forward',
  Backward: 'page-backward',
  Fade: 'page-fade',
  /** Transition within a section: the content changes, the shell stays. */
  Hold: 'page-hold',
} as const;

export type PageTransition = (typeof PAGE_TRANSITION)[keyof typeof PAGE_TRANSITION];

interface LocationChange {
  fromLocation?: ParsedLocation;
  toLocation: ParsedLocation;
  pathChanged: boolean;
}

/** First URL path segment; tabs sharing a layout route share the same section. */
function toSection(pathname: string): string {
  return pathname.split('/')[1] ?? '';
}

function toNavIndex(pathname: string, targets: readonly string[]): number {
  const target = pickActiveNav(pathname, targets);

  return target === null ? -1 : targets.indexOf(target);
}

/**
 * Picks directional slide transitions across top-level nav items, dissolve within a shared
 * section or for off-menu routes, and `false` on initial visit or search-only changes.
 */
export function toPageTransitionTypes({
  fromLocation,
  toLocation,
  pathChanged,
}: LocationChange): PageTransition[] | false {
  if (fromLocation === undefined || !pathChanged) return false;

  if (toSection(fromLocation.pathname) === toSection(toLocation.pathname)) return [PAGE_TRANSITION.Hold];

  const { targets } = getSidebarNavigation();
  const from = toNavIndex(fromLocation.pathname, targets);
  const to = toNavIndex(toLocation.pathname, targets);
  if (from < 0 || to < 0 || from === to) return [PAGE_TRANSITION.Fade];

  return [from < to ? PAGE_TRANSITION.Forward : PAGE_TRANSITION.Backward];
}
