const DEGREE_PRECISION = 1;

const LOAD_PRECISION = 2;

const TEMPERATURE_WARN_CELSIUS = 75;
const TEMPERATURE_BAD_CELSIUS = 85;

export function formatLoad(value: number): string {
  return value.toFixed(LOAD_PRECISION);
}

export function formatCelsius(value: number): string {
  return `${value.toFixed(DEGREE_PRECISION)} °C`;
}

export function toTemperatureTone(celsius: number): string {
  if (celsius >= TEMPERATURE_BAD_CELSIUS) {
    return 'text-signal-bad';
  }

  if (celsius >= TEMPERATURE_WARN_CELSIUS) {
    return 'text-signal-warn';
  }

  return 'text-signal-ok';
}
