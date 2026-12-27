const TWO_COLUMNS = 2;
const THREE_COLUMNS = 3;

export function toGroupTileGrid(count: number): string {
  if (count <= 1) return 'grid grid-cols-1 gap-2 sm:max-w-md';
  if (count === TWO_COLUMNS) return 'grid grid-cols-1 gap-2 sm:grid-cols-2';

  return 'grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3';
}

export function toNodeTileGrid(count: number): string {
  if (count <= 1) return 'grid grid-cols-1 gap-2 sm:max-w-md';
  if (count === TWO_COLUMNS) return 'grid grid-cols-1 gap-2 sm:grid-cols-2';
  if (count === THREE_COLUMNS) return 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3';

  return 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4';
}
