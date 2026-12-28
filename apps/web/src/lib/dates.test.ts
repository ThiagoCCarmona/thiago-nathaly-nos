import { describe, expect, it } from 'vitest';
import { getLocalTodayIsoDate } from './dates';

describe('getLocalTodayIsoDate', () => {
  it('returns the local YYYY-MM-DD date late in the evening regardless of UTC offset', () => {
    expect(getLocalTodayIsoDate(new Date(2026, 11, 28, 23, 30, 0))).toBe(
      '2026-12-28',
    );
  });

  it('zero-pads single-digit months and days early in the morning', () => {
    expect(getLocalTodayIsoDate(new Date(2026, 0, 5, 0, 15, 0))).toBe(
      '2026-01-05',
    );
  });

  it('defaults to the current local date in YYYY-MM-DD format', () => {
    const now = new Date();
    const expected = `${String(now.getFullYear()).padStart(4, '0')}-${String(
      now.getMonth() + 1,
    ).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect(getLocalTodayIsoDate()).toBe(expected);
  });
});
