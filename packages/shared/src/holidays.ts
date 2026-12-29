import type { AccentColor, CounterMode } from './memories.js';

export interface BrazilianHoliday {
  date: string;
  name: string;
}

export interface CalendarCounterSource {
  id: string;
  title: string;
  mode: CounterMode;
  referenceDate: string;
  accentColor: AccentColor;
  showInCalendar: boolean;
}

export interface CalendarCounterMatch {
  id: string;
  title: string;
  mode: CounterMode;
  referenceDate: string;
  accentColor: AccentColor;
  isAnniversary: boolean;
  anniversaryYears: number | null;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function formatUtcDate(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysUtc(year: number, month: number, day: number, offsetDays: number): string {
  const dt = new Date(Date.UTC(year, month - 1, day + offsetDays));
  return formatUtcDate(dt);
}

/**
 * Computes Gregorian Easter Sunday (month 1..12, day 1..31) via the
 * Meeus/Jones/Butcher algorithm.
 */
export function computeGregorianEaster(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/**
 * Returns Brazil's national holidays (fixed federal dates + Easter-derived
 * dates: Carnaval, Sexta-feira Santa, Páscoa, and Corpus Christi) for `year`.
 */
export function getBrazilianNationalHolidays(year: number): BrazilianHoliday[] {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) {
    return [];
  }

  const easter = computeGregorianEaster(year);
  const fixed: BrazilianHoliday[] = [
    { date: `${year}-01-01`, name: 'Confraternização Universal' },
    { date: `${year}-04-21`, name: 'Tiradentes' },
    { date: `${year}-05-01`, name: 'Dia do Trabalho' },
    { date: `${year}-09-07`, name: 'Independência do Brasil' },
    { date: `${year}-10-12`, name: 'Nossa Senhora Aparecida' },
    { date: `${year}-11-02`, name: 'Finados' },
    { date: `${year}-11-15`, name: 'Proclamação da República' },
    { date: `${year}-11-20`, name: 'Dia da Consciência Negra' },
    { date: `${year}-12-25`, name: 'Natal' },
  ];

  const movable: BrazilianHoliday[] = [
    { date: addDaysUtc(year, easter.month, easter.day, -47), name: 'Carnaval' },
    { date: addDaysUtc(year, easter.month, easter.day, -2), name: 'Sexta-feira Santa' },
    { date: addDaysUtc(year, easter.month, easter.day, 0), name: 'Páscoa' },
    { date: addDaysUtc(year, easter.month, easter.day, 60), name: 'Corpus Christi' },
  ];

  return [...fixed, ...movable].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name),
  );
}

/**
 * Resolves which calendar-enabled counters occur on `isoDate` (`YYYY-MM-DD`):
 * - `countdown` and `since_reset`: exact match on `referenceDate`.
 * - `count_up`: exact match on `referenceDate` (`isAnniversary: false`, `anniversaryYears: 0`),
 *   plus annual anniversary on every subsequent year (`year > refYear`) matching the month/day
 *   (Feb 29 anniversaries are observed on Feb 28 in non-leap years).
 */
export function resolveCountersForCalendarDate(
  counters: readonly CalendarCounterSource[],
  isoDate: string,
): CalendarCounterMatch[] {
  const targetParts = isoDate.split('-');
  if (targetParts.length !== 3) {
    return [];
  }
  const targetYear = Number(targetParts[0]);
  const targetMonth = Number(targetParts[1]);
  const targetDay = Number(targetParts[2]);
  if (!Number.isInteger(targetYear) || !Number.isInteger(targetMonth) || !Number.isInteger(targetDay)) {
    return [];
  }

  const matches: CalendarCounterMatch[] = [];

  for (const counter of counters) {
    if (!counter.showInCalendar) {
      continue;
    }

    if (counter.mode === 'countdown' || counter.mode === 'since_reset') {
      if (counter.referenceDate === isoDate) {
        matches.push({
          id: counter.id,
          title: counter.title,
          mode: counter.mode,
          referenceDate: counter.referenceDate,
          accentColor: counter.accentColor,
          isAnniversary: false,
          anniversaryYears: null,
        });
      }
      continue;
    }

    // count_up: exact referenceDate or annual anniversary in later years
    if (counter.referenceDate === isoDate) {
      matches.push({
        id: counter.id,
        title: counter.title,
        mode: counter.mode,
        referenceDate: counter.referenceDate,
        accentColor: counter.accentColor,
        isAnniversary: false,
        anniversaryYears: 0,
      });
      continue;
    }

    const refParts = counter.referenceDate.split('-');
    if (refParts.length !== 3) {
      continue;
    }
    const refYear = Number(refParts[0]);
    const refMonth = Number(refParts[1]);
    const refDay = Number(refParts[2]);
    if (targetYear <= refYear) {
      continue;
    }

    const effectiveDay =
      refMonth === 2 && refDay === 29 && !isLeapYear(targetYear) ? 28 : refDay;
    if (targetMonth === refMonth && targetDay === effectiveDay) {
      matches.push({
        id: counter.id,
        title: counter.title,
        mode: counter.mode,
        referenceDate: counter.referenceDate,
        accentColor: counter.accentColor,
        isAnniversary: true,
        anniversaryYears: targetYear - refYear,
      });
    }
  }

  return matches;
}

/**
 * Checks whether a URL points to a Google Maps place or business profile page.
 */
export function isGoogleMapsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (host === 'maps.app.goo.gl' || host === 'maps.google.com' || host === 'maps.google.com.br') {
      return true;
    }
    if ((host === 'google.com' || host === 'www.google.com' || host === 'google.com.br' || host === 'www.google.com.br') && (path.startsWith('/maps') || path === '/maps')) {
      return true;
    }
    if (host === 'goo.gl' && path.startsWith('/maps')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Builds a deterministic Google Maps business/place search URL from a place
 * title plus optional neighborhood and city/region.
 */
export function buildGoogleMapsSearchUrl(
  title: string,
  neighborhood?: string | null,
  regionCity?: string | null,
): string {
  const parts = [title, neighborhood, regionCity]
    .map((part) => part?.trim() ?? '')
    .filter((part) => part.length > 0);
  const query = parts.join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
