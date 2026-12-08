import { stripWordJoiners } from '@test/wordJoiner';
import i18next from 'i18next';
import { afterEach, describe, expect, it } from 'vitest';

import { formatAge, formatBytes, formatDate, formatDateTime, formatDuration, formatRate } from '../format';

describe('connection age', () => {
  it('in the first minute counts in seconds', () => {
    expect(formatAge(0)).toBe('0 с');
    expect(formatAge(59.9)).toBe('59 с');
  });

  it('does not show a negative age: the browser and device clocks diverge', () => {
    expect(formatAge(-3)).toBe('0 с');
  });

  it('beyond a minute rounds down to minutes, hours and days', () => {
    expect(formatAge(60)).toBe('1 мин');
    expect(formatAge(3599)).toBe('59 мин');
    expect(formatAge(3600)).toBe('1 ч');
    expect(formatAge(86_399)).toBe('23 ч');
    expect(formatAge(86_400)).toBe('1 д');
  });
});

describe('bytes', () => {
  it('keeps the unit while the rounded amount stays below the step', () => {
    expect(formatBytes(1023)).toBe('1023\u00a0Б');
    expect(formatBytes(1024)).toBe('1.0\u00a0кБ');
  });

  it('moves to the next unit when rounding reaches the step', () => {
    expect(formatBytes(1_048_575)).toBe('1.0\u00a0МБ');
    expect(formatBytes(1_073_741_823)).toBe('1.0\u00a0ГБ');
    expect(formatBytes(1_099_511_627_775)).toBe('1.0\u00a0ТБ');
  });

  it('does not move on before the amount rounds up', () => {
    expect(formatBytes(1_048_575 - 52)).toBe('1023.9\u00a0кБ');
  });
});

describe('rate', () => {
  it('joins the unit to the slash so it does not break after it', () => {
    expect(formatRate(2048)).toContain('/\u2060с');
  });

  it('reads as bytes per second once the joiner is dropped', () => {
    expect(stripWordJoiners(formatRate(2048))).toBe(`${stripWordJoiners(formatBytes(2048))}/с`);
  });
});

describe('date', () => {
  const at = new Date(2025, 8, 11, 17, 13, 20);

  it('prints the date in digits in the order of the interface language', () => {
    expect(formatDate(at)).toBe('11.09.2025');
  });

  it('with time prints the same date and time to the minute', () => {
    expect(formatDateTime(at)).toBe('11.09.2025, 17:13');
  });
});

describe('duration', () => {
  afterEach(async () => {
    await i18next.changeLanguage('ru');
  });

  it.each([
    ['30s', '30 с'],
    ['1m', '1 мин'],
    ['5m', '5 мин'],
    ['1h', '1 ч'],
    ['2d', '2 д'],
    ['1m30s', '1 мин 30 с'],
  ])('localizes %s to %s in Russian', (raw, expected) => {
    expect(formatDuration(raw)).toBe(expected);
  });

  it('localizes durations in English', async () => {
    await i18next.changeLanguage('en');

    expect(formatDuration('30s')).toBe('30 s');
    expect(formatDuration('1m')).toBe('1 min');
    expect(formatDuration('1h')).toBe('1 h');
  });

  it.each(['', 'invalid', '500ms', '1m foo'])('returns unrecognized %j unchanged', (raw) => {
    expect(formatDuration(raw)).toBe(raw);
  });
});
