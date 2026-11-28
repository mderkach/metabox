const DEGREE_PRECISION = 1;

const LOAD_PRECISION = 2;

export function formatLoad(value: number): string {
  return value.toFixed(LOAD_PRECISION);
}

export function formatCelsius(value: number): string {
  return `${value.toFixed(DEGREE_PRECISION)} °C`;
}
