export function scrollToLinkedProxy(row: HTMLElement | null) {
  if (typeof row?.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' });
}
