const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const BR_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/**
 * Returns a local YYYY-MM-DD calendar date string derived from local clock
 * components (rather than UTC toISOString), preventing late-night timezone
 * rollovers in Brazil (UTC-3).
 */
export function getLocalTodayIsoDate(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Validates that `isoDate` (`YYYY-MM-DD`) represents a real Gregorian date. */
export function isValidIsoCalendarDate(isoDate: string): boolean {
  const match = ISO_DATE_RE.exec(isoDate.trim());
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/** Formats an ISO calendar date (`YYYY-MM-DD`) into Brazilian `dd/mm/yyyy`. */
export function formatIsoDatePtBr(isoDate: string): string {
  const match = ISO_DATE_RE.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/** Formats an ISO timestamp into Brazilian `dd/mm/yyyy HH:mm`. */
export function formatIsoDateTimePtBr(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Parses a strict Brazilian date (`dd/mm/yyyy`) into canonical ISO (`YYYY-MM-DD`),
 * returning `null` if incomplete or not a real calendar date (e.g. `31/02/2026`).
 */
export function parseBrDateToIso(brDate: string): string | null {
  const trimmed = brDate.trim();
  const isoMatch = ISO_DATE_RE.exec(trimmed);
  if (isoMatch) {
    return isValidIsoCalendarDate(trimmed) ? trimmed : null;
  }

  const match = BR_DATE_RE.exec(trimmed);
  if (!match) {
    return null;
  }
  const day = match[1]!;
  const month = match[2]!;
  const year = match[3]!;
  const iso = `${year}-${month}-${day}`;
  return isValidIsoCalendarDate(iso) ? iso : null;
}

/**
 * Applies progressive Brazilian date masking (`dd/mm/aaaa`) while typing digits,
 * and converts pasted canonical ISO dates (`YYYY-MM-DD`) cleanly to `dd/mm/yyyy`.
 */
export function maskBrDateInput(raw: string): string {
  const trimmed = raw.trim();
  if (ISO_DATE_RE.test(trimmed)) {
    return formatIsoDatePtBr(trimmed);
  }
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) {
    return digits;
  }
  if (digits.length <= 4) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}
