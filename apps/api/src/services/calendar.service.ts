import {
  COUPLE_USERNAMES,
  classifyCalendarDay,
  computeFreeIntervals,
  formatMinutesToHhmm,
  getBrazilianNationalHolidays,
  parseHhmmToMinutes,
  resolveCountersForCalendarDate,
  usernameSchema,
  type AuthUser,
  type CalendarCounterSource,
  type CalendarDaySummary,
  type CalendarHolidayDto,
  type CalendarMonthResponseDto,
  type CoupleEventDto,
  type CoupleUsername,
  type CoupleWindowSettings,
  type CreateCoupleEventInput,
  type GoogleCalendarEventDto,
  type GoogleCalendarListItem,
  type GoogleCalendarStatusDto,
  type MinuteInterval,
  type UpdateCoupleEventInput,
  type UpdateGoogleCalendarPrefsInput,
} from '@nos/shared';
import { and, asc, eq, gte, inArray, lt, gt, lte } from 'drizzle-orm';
import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/client.js';
import {
  coupleEvents,
  coupleSettings,
  googleIntegrations,
  manualBusyDays,
  users,
} from '../db/schema.js';
import { decryptSecret, encryptSecret } from '../lib/crypto.js';
import {
  DEFAULT_CALENDAR_TIMEZONE,
  isHolidayCalendarId,
  parseAllDayEndDateExclusive,
  parseAllDayStartDate,
  resolveAllDayDateBounds,
  type GoogleCalendarClient,
  type GoogleCalendarRawEvent,
  type GoogleEventPayload,
} from './google-calendar.client.js';
import { isUuid } from './media.service.js';
import type { PushService } from './push.service.js';

const MINUTES_PER_DAY = 1440;

export const CALENDAR_DEEP_LINK = '/app/hub/agenda';
export const GOOGLE_CONNECTED_REDIRECT = `${CALENDAR_DEEP_LINK}?google=connected`;
export const GOOGLE_ERROR_REDIRECT = `${CALENDAR_DEEP_LINK}?google=error`;
export const FREEBUSY_CACHE_TTL_MS = 5 * 60 * 1000;

const DEFAULT_WINDOWS: CoupleWindowSettings = {
  weekdayFreeStart: '18:00',
  weekdayFreeEnd: '23:00',
  weekendFreeStart: '09:00',
  weekendFreeEnd: '23:00',
};

const YEAR_MONTH_RE = /^\d{4}-\d{2}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const PARTNER_LABELS: Record<CoupleUsername, string> = {
  thiago: 'Thiago',
  nathaly: 'Nathaly',
};

/** Raised when Google OAuth environment variables are not configured (HTTP 503). */
export class CalendarConfigError extends Error {
  readonly statusCode = 503;

  constructor(message = 'Google Calendar não está configurado no servidor') {
    super(message);
    this.name = 'CalendarConfigError';
  }
}

/** Raised when an OAuth CSRF state parameter is invalid, expired, or mismatched (HTTP 400). */
export class CalendarStateError extends Error {
  readonly statusCode = 400;

  constructor(message = 'Estado OAuth inválido ou expirado') {
    super(message);
    this.name = 'CalendarStateError';
  }
}

/** Raised when a calendar request fails domain validation (HTTP 400). */
export class CalendarValidationError extends Error {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'CalendarValidationError';
  }
}

/** Raised when a requested calendar resource does not exist (HTTP 404). */
export class CalendarNotFoundError extends Error {
  readonly statusCode = 404;

  constructor(message = 'Evento não encontrado') {
    super(message);
    this.name = 'CalendarNotFoundError';
  }
}

export interface CalendarUserSummary {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface GoogleIntegrationRecord {
  userId: string;
  email: string;
  encryptedRefreshToken: string;
  targetCalendarId: string;
  freebusyCalendarIds: string[];
  shareEventTitles: boolean;
  updatedAt: Date;
}

export interface CoupleEventRecord {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  linkedIdeaId: string | null;
  createdByUserId: string;
  createdByUsername: CoupleUsername;
  googleEventIdThiago: string | null;
  googleEventIdNathaly: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ManualBusyDayRecord {
  userId: string;
  username: CoupleUsername;
  date: string;
  note: string | null;
}

export interface NextUpcomingEventDto {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  location: string | null;
}

export interface CreateCoupleEventRecordInput {
  title: string;
  description: string | null;
  location: string | null;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  linkedIdeaId: string | null;
  createdByUserId: string;
}

export interface UpdateCoupleEventRecordInput {
  title?: string;
  description?: string | null;
  location?: string | null;
  startsAt?: Date;
  endsAt?: Date;
  allDay?: boolean;
  linkedIdeaId?: string | null;
}

export interface CalendarRepository {
  listCoupleUsers(): Promise<CalendarUserSummary[]>;
  getWindows(): Promise<CoupleWindowSettings>;
  upsertWindows(windows: CoupleWindowSettings): Promise<CoupleWindowSettings>;
  listGoogleIntegrations(): Promise<GoogleIntegrationRecord[]>;
  findGoogleIntegrationByUserId(
    userId: string,
  ): Promise<GoogleIntegrationRecord | null>;
  upsertGoogleIntegration(input: {
    userId: string;
    email: string;
    encryptedRefreshToken: string;
    targetCalendarId?: string;
    freebusyCalendarIds?: string[];
    shareEventTitles?: boolean;
  }): Promise<GoogleIntegrationRecord>;
  updateGooglePreferences(
    userId: string,
    input: UpdateGoogleCalendarPrefsInput,
  ): Promise<GoogleIntegrationRecord | null>;
  deleteGoogleIntegration(userId: string): Promise<boolean>;
  listManualBusyDays(
    startDate: string,
    endDate: string,
  ): Promise<ManualBusyDayRecord[]>;
  upsertManualBusyDay(
    userId: string,
    date: string,
    note: string | null,
  ): Promise<void>;
  deleteManualBusyDay(userId: string, date: string): Promise<void>;
  listEventsOverlapping(
    startUtc: Date,
    endUtc: Date,
  ): Promise<CoupleEventRecord[]>;
  findEventById(id: string): Promise<CoupleEventRecord | null>;
  createEvent(
    input: CreateCoupleEventRecordInput,
  ): Promise<CoupleEventRecord>;
  updateEvent(
    id: string,
    input: UpdateCoupleEventRecordInput,
  ): Promise<CoupleEventRecord | null>;
  updateEventGoogleIds(
    id: string,
    googleIds: {
      googleEventIdThiago?: string | null;
      googleEventIdNathaly?: string | null;
    },
  ): Promise<CoupleEventRecord | null>;
  deleteEvent(id: string): Promise<boolean>;
  findNextUpcomingEvent(now: Date): Promise<NextUpcomingEventDto | null>;
}

export interface CalendarServiceOptions {
  env: Pick<AppEnv, 'ENCRYPTION_KEY'>;
  googleClient: GoogleCalendarClient;
  pushService?: Pick<PushService, 'notifyPartner'>;
  findAccessibleIdeaById?: (
    id: string,
    viewerUserId: string,
  ) => Promise<{ id: string; isSecret?: boolean } | null>;
  listCounters?: () => Promise<CalendarCounterSource[]>;
  now?: () => Date;
}

export interface CalendarEventMutationResult {
  event: CoupleEventDto;
  syncWarnings: string[];
}

export interface CalendarService {
  createGoogleAuthUrl(userId: string): { url: string };
  handleGoogleOAuthCallback(input: {
    userId: string;
    state?: string;
    code?: string;
    error?: string;
  }): Promise<string>;
  disconnectGoogle(userId: string): Promise<{ ok: true }>;
  getGoogleStatus(userId: string): Promise<GoogleCalendarStatusDto>;
  updateGooglePreferences(
    userId: string,
    input: UpdateGoogleCalendarPrefsInput,
  ): Promise<GoogleCalendarStatusDto>;
  updateWindows(input: CoupleWindowSettings): Promise<CoupleWindowSettings>;
  getMonthCalendar(input: {
    month: string;
    tz?: string;
    refresh?: boolean;
    viewerUsername?: CoupleUsername;
  }): Promise<CalendarMonthResponseDto>;
  setManualBusyDay(
    userId: string,
    date: string,
    note?: string | null,
  ): Promise<{ ok: true; date: string }>;
  clearManualBusyDay(
    userId: string,
    date: string,
  ): Promise<{ ok: true; date: string }>;
  createEvent(
    authUser: AuthUser,
    input: CreateCoupleEventInput,
  ): Promise<CalendarEventMutationResult>;
  updateEvent(
    id: string,
    authUser: AuthUser,
    input: UpdateCoupleEventInput,
  ): Promise<CalendarEventMutationResult>;
  deleteEvent(
    id: string,
    authUser: AuthUser,
  ): Promise<{ ok: true; syncWarnings: string[] }>;
  getNextUpcomingEvent(now?: Date): Promise<NextUpcomingEventDto | null>;
}

const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getZonedFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = dateFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    dateFormatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/** Validates an IANA timezone name, falling back safely to America/Sao_Paulo. */
export function resolveSafeTimezone(tz?: string): string {
  const candidate = tz?.trim();
  if (!candidate) {
    return DEFAULT_CALENDAR_TIMEZONE;
  }
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_CALENDAR_TIMEZONE;
  }
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) {
    return false;
  }
  const [yStr, mStr, dStr] = value.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

export function isValidYearMonth(value: string): boolean {
  if (!YEAR_MONTH_RE.test(value)) {
    return false;
  }
  const monthNum = Number(value.slice(5, 7));
  return monthNum >= 1 && monthNum <= 12;
}

function getZonedDateTimeParts(date: Date, timeZone: string) {
  const parts = getZonedFormatter(timeZone).formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? '0');

  const year = lookup('year');
  const month = lookup('month');
  const day = lookup('day');
  const hour = lookup('hour') % 24;
  const minute = lookup('minute');
  const second = lookup('second');
  return { year, month, day, hour, minute, second };
}

function zonedMidnightToUtcMs(
  year: number,
  month: number,
  day: number,
  timeZone: string,
): number {
  const targetAsUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
  let utcMs = targetAsUtc;
  for (let i = 0; i < 2; i++) {
    const p = getZonedDateTimeParts(new Date(utcMs), timeZone);
    const actualAsUtc = Date.UTC(
      p.year,
      p.month - 1,
      p.day,
      p.hour,
      p.minute,
      p.second,
    );
    utcMs -= actualAsUtc - targetAsUtc;
  }
  return utcMs;
}

function isWeekendIsoDate(isoDate: string): boolean {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const dayOfWeek = new Date(
    Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)),
  ).getUTCDay();
  return dayOfWeek === 0 || dayOfWeek === 6;
}

function buildMonthDays(
  month: string,
  timeZone: string,
): { date: string; startUtcMs: number; endUtcMs: number }[] {
  const year = Number(month.slice(0, 4));
  const monthNum = Number(month.slice(5, 7));
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const days: { date: string; startUtcMs: number; endUtcMs: number }[] = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${String(monthNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const startUtcMs = zonedMidnightToUtcMs(year, monthNum, day, timeZone);
    const nextUtc = new Date(Date.UTC(year, monthNum - 1, day + 1));
    const endUtcMs = zonedMidnightToUtcMs(
      nextUtc.getUTCFullYear(),
      nextUtc.getUTCMonth() + 1,
      nextUtc.getUTCDate(),
      timeZone,
    );
    days.push({ date, startUtcMs, endUtcMs });
  }
  return days;
}

function computeDayOverlapInterval(
  startMs: number,
  endMs: number,
  dayStartUtcMs: number,
  dayEndUtcMs: number,
  timeZone: string,
): MinuteInterval | null {
  const overlapStartMs = Math.max(startMs, dayStartUtcMs);
  const overlapEndMs = Math.min(endMs, dayEndUtcMs);
  if (overlapEndMs <= overlapStartMs) {
    return null;
  }

  const startMin =
    overlapStartMs <= dayStartUtcMs
      ? 0
      : (() => {
          const p = getZonedDateTimeParts(new Date(overlapStartMs), timeZone);
          return p.hour * 60 + p.minute;
        })();

  let endMin: number;
  if (overlapEndMs >= dayEndUtcMs) {
    endMin = MINUTES_PER_DAY;
  } else {
    const p = getZonedDateTimeParts(new Date(overlapEndMs), timeZone);
    endMin = p.hour * 60 + p.minute + (p.second > 0 ? 1 : 0);
  }

  if (endMin <= startMin) {
    endMin = Math.min(MINUTES_PER_DAY, startMin + 1);
  }

  return {
    startMin: Math.max(0, Math.min(MINUTES_PER_DAY, startMin)),
    endMin: Math.max(0, Math.min(MINUTES_PER_DAY, endMin)),
  };
}

function parseCoupleUsername(value: string): CoupleUsername {
  const parsed = usernameSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid couple username in calendar data: ${value}`);
  }
  return parsed.data;
}

export function toCoupleEventDto(record: CoupleEventRecord): CoupleEventDto {
  return {
    id: record.id,
    title: record.title,
    description: record.description,
    location: record.location,
    startsAt: record.startsAt.toISOString(),
    endsAt: record.endsAt.toISOString(),
    allDay: record.allDay,
    linkedIdeaId: record.linkedIdeaId,
    createdByUserId: record.createdByUserId,
    createdByUsername: record.createdByUsername,
    googleSyncedThiago: Boolean(record.googleEventIdThiago),
    googleSyncedNathaly: Boolean(record.googleEventIdNathaly),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toGoogleEventPayload(
  event: CoupleEventRecord,
  timeZone = DEFAULT_CALENDAR_TIMEZONE,
): GoogleEventPayload {
  return {
    title: event.title,
    description: event.description,
    location: event.location,
    startsAt: event.startsAt.toISOString(),
    endsAt: event.endsAt.toISOString(),
    allDay: event.allDay,
    timeZone,
  };
}

function formatEventDateForPush(startsAt: Date, allDay: boolean): string {
  if (allDay) {
    const iso = startsAt.toISOString();
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)} (dia inteiro)`;
  }
  const p = getZonedDateTimeParts(startsAt, DEFAULT_CALENDAR_TIMEZONE);
  return `${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')} às ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

function normalizeCalendarIdList(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of ids) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function eventMatchesAllDayDate(
  event: { startsAt: Date | string; endsAt: Date | string },
  date: string,
  timeZone: string = DEFAULT_CALENDAR_TIMEZONE,
): boolean {
  const startIso =
    typeof event.startsAt === 'string'
      ? event.startsAt
      : event.startsAt.toISOString();
  const endIso =
    typeof event.endsAt === 'string'
      ? event.endsAt
      : event.endsAt.toISOString();
  const { startDate, endDateExclusive } = resolveAllDayDateBounds(
    startIso,
    endIso,
    timeZone,
  );
  return date >= startDate && date < endDateExclusive;
}

function normalizeHolidayKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** PostgreSQL-backed CalendarRepository powered by Drizzle ORM. */
export function createPgCalendarRepository(
  db: AppDatabase,
): CalendarRepository {
  async function findEventById(id: string): Promise<CoupleEventRecord | null> {
    if (!isUuid(id)) {
      return null;
    }
    const [row] = await db
      .select({
        id: coupleEvents.id,
        title: coupleEvents.title,
        description: coupleEvents.description,
        location: coupleEvents.location,
        startsAt: coupleEvents.startsAt,
        endsAt: coupleEvents.endsAt,
        allDay: coupleEvents.allDay,
        linkedIdeaId: coupleEvents.linkedIdeaId,
        createdByUserId: coupleEvents.createdByUserId,
        createdByUsername: users.username,
        googleEventIdThiago: coupleEvents.googleEventIdThiago,
        googleEventIdNathaly: coupleEvents.googleEventIdNathaly,
        createdAt: coupleEvents.createdAt,
        updatedAt: coupleEvents.updatedAt,
      })
      .from(coupleEvents)
      .innerJoin(users, eq(coupleEvents.createdByUserId, users.id))
      .where(eq(coupleEvents.id, id))
      .limit(1);

    if (!row) {
      return null;
    }
    return {
      ...row,
      createdByUsername: parseCoupleUsername(row.createdByUsername),
    };
  }

  return {
    async listCoupleUsers(): Promise<CalendarUserSummary[]> {
      const rows = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        })
        .from(users)
        .where(inArray(users.username, [...COUPLE_USERNAMES]));

      return rows.map((row) => ({
        id: row.id,
        username: parseCoupleUsername(row.username),
        displayName: row.displayName,
      }));
    },

    async getWindows(): Promise<CoupleWindowSettings> {
      const [row] = await db
        .select({
          weekdayFreeStart: coupleSettings.weekdayFreeStart,
          weekdayFreeEnd: coupleSettings.weekdayFreeEnd,
          weekendFreeStart: coupleSettings.weekendFreeStart,
          weekendFreeEnd: coupleSettings.weekendFreeEnd,
        })
        .from(coupleSettings)
        .where(eq(coupleSettings.id, 1))
        .limit(1);

      return row ?? { ...DEFAULT_WINDOWS };
    },

    async upsertWindows(
      windows: CoupleWindowSettings,
    ): Promise<CoupleWindowSettings> {
      const now = new Date();
      const [row] = await db
        .insert(coupleSettings)
        .values({
          id: 1,
          weekdayFreeStart: windows.weekdayFreeStart,
          weekdayFreeEnd: windows.weekdayFreeEnd,
          weekendFreeStart: windows.weekendFreeStart,
          weekendFreeEnd: windows.weekendFreeEnd,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: coupleSettings.id,
          set: {
            weekdayFreeStart: windows.weekdayFreeStart,
            weekdayFreeEnd: windows.weekdayFreeEnd,
            weekendFreeStart: windows.weekendFreeStart,
            weekendFreeEnd: windows.weekendFreeEnd,
            updatedAt: now,
          },
        })
        .returning({
          weekdayFreeStart: coupleSettings.weekdayFreeStart,
          weekdayFreeEnd: coupleSettings.weekdayFreeEnd,
          weekendFreeStart: coupleSettings.weekendFreeStart,
          weekendFreeEnd: coupleSettings.weekendFreeEnd,
        });

      return row ?? { ...windows };
    },

    async listGoogleIntegrations(): Promise<GoogleIntegrationRecord[]> {
      const rows = await db
        .select({
          userId: googleIntegrations.userId,
          email: googleIntegrations.email,
          encryptedRefreshToken: googleIntegrations.encryptedRefreshToken,
          targetCalendarId: googleIntegrations.targetCalendarId,
          freebusyCalendarIds: googleIntegrations.freebusyCalendarIdsJson,
          shareEventTitles: googleIntegrations.shareEventTitles,
          updatedAt: googleIntegrations.updatedAt,
        })
        .from(googleIntegrations);

      return rows.map((row) => ({
        ...row,
        freebusyCalendarIds: Array.isArray(row.freebusyCalendarIds)
          ? row.freebusyCalendarIds
          : ['primary'],
      }));
    },

    async findGoogleIntegrationByUserId(
      userId: string,
    ): Promise<GoogleIntegrationRecord | null> {
      if (!isUuid(userId)) {
        return null;
      }
      const [row] = await db
        .select({
          userId: googleIntegrations.userId,
          email: googleIntegrations.email,
          encryptedRefreshToken: googleIntegrations.encryptedRefreshToken,
          targetCalendarId: googleIntegrations.targetCalendarId,
          freebusyCalendarIds: googleIntegrations.freebusyCalendarIdsJson,
          shareEventTitles: googleIntegrations.shareEventTitles,
          updatedAt: googleIntegrations.updatedAt,
        })
        .from(googleIntegrations)
        .where(eq(googleIntegrations.userId, userId))
        .limit(1);

      if (!row) {
        return null;
      }
      return {
        ...row,
        freebusyCalendarIds: Array.isArray(row.freebusyCalendarIds)
          ? row.freebusyCalendarIds
          : ['primary'],
      };
    },

    async upsertGoogleIntegration(input): Promise<GoogleIntegrationRecord> {
      const now = new Date();
      const targetCalendarId = input.targetCalendarId ?? 'primary';
      const freebusyCalendarIds = input.freebusyCalendarIds ?? ['primary'];
      const shareEventTitles = input.shareEventTitles ?? true;

      const [row] = await db
        .insert(googleIntegrations)
        .values({
          userId: input.userId,
          email: input.email,
          encryptedRefreshToken: input.encryptedRefreshToken,
          targetCalendarId,
          freebusyCalendarIdsJson: freebusyCalendarIds,
          shareEventTitles,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: googleIntegrations.userId,
          set: {
            email: input.email,
            encryptedRefreshToken: input.encryptedRefreshToken,
            updatedAt: now,
            ...(input.targetCalendarId !== undefined
              ? { targetCalendarId: input.targetCalendarId }
              : {}),
            ...(input.freebusyCalendarIds !== undefined
              ? { freebusyCalendarIdsJson: input.freebusyCalendarIds }
              : {}),
            ...(input.shareEventTitles !== undefined
              ? { shareEventTitles: input.shareEventTitles }
              : {}),
          },
        })
        .returning({
          userId: googleIntegrations.userId,
          email: googleIntegrations.email,
          encryptedRefreshToken: googleIntegrations.encryptedRefreshToken,
          targetCalendarId: googleIntegrations.targetCalendarId,
          freebusyCalendarIds: googleIntegrations.freebusyCalendarIdsJson,
          shareEventTitles: googleIntegrations.shareEventTitles,
          updatedAt: googleIntegrations.updatedAt,
        });

      if (!row) {
        throw new Error('Failed to save Google Calendar integration');
      }
      return {
        ...row,
        freebusyCalendarIds: Array.isArray(row.freebusyCalendarIds)
          ? row.freebusyCalendarIds
          : ['primary'],
      };
    },

    async updateGooglePreferences(
      userId: string,
      input: UpdateGoogleCalendarPrefsInput,
    ): Promise<GoogleIntegrationRecord | null> {
      if (!isUuid(userId)) {
        return null;
      }
      const [row] = await db
        .update(googleIntegrations)
        .set({
          targetCalendarId: input.targetCalendarId,
          freebusyCalendarIdsJson: input.freebusyCalendarIds,
          ...(input.shareEventTitles !== undefined
            ? { shareEventTitles: input.shareEventTitles }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(googleIntegrations.userId, userId))
        .returning({
          userId: googleIntegrations.userId,
          email: googleIntegrations.email,
          encryptedRefreshToken: googleIntegrations.encryptedRefreshToken,
          targetCalendarId: googleIntegrations.targetCalendarId,
          freebusyCalendarIds: googleIntegrations.freebusyCalendarIdsJson,
          shareEventTitles: googleIntegrations.shareEventTitles,
          updatedAt: googleIntegrations.updatedAt,
        });

      if (!row) {
        return null;
      }
      return {
        ...row,
        freebusyCalendarIds: Array.isArray(row.freebusyCalendarIds)
          ? row.freebusyCalendarIds
          : ['primary'],
      };
    },

    async deleteGoogleIntegration(userId: string): Promise<boolean> {
      if (!isUuid(userId)) {
        return false;
      }
      const deleted = await db
        .delete(googleIntegrations)
        .where(eq(googleIntegrations.userId, userId))
        .returning({ userId: googleIntegrations.userId });
      return deleted.length > 0;
    },

    async listManualBusyDays(
      startDate: string,
      endDate: string,
    ): Promise<ManualBusyDayRecord[]> {
      const rows = await db
        .select({
          userId: manualBusyDays.userId,
          username: users.username,
          date: manualBusyDays.date,
          note: manualBusyDays.note,
        })
        .from(manualBusyDays)
        .innerJoin(users, eq(manualBusyDays.userId, users.id))
        .where(
          and(
            gte(manualBusyDays.date, startDate),
            lte(manualBusyDays.date, endDate),
          ),
        );

      return rows.map((row) => ({
        userId: row.userId,
        username: parseCoupleUsername(row.username),
        date: row.date,
        note: row.note,
      }));
    },

    async upsertManualBusyDay(
      userId: string,
      date: string,
      note: string | null,
    ): Promise<void> {
      await db
        .insert(manualBusyDays)
        .values({
          userId,
          date,
          note,
        })
        .onConflictDoUpdate({
          target: [manualBusyDays.userId, manualBusyDays.date],
          set: { note },
        });
    },

    async deleteManualBusyDay(userId: string, date: string): Promise<void> {
      if (!isUuid(userId)) {
        return;
      }
      await db
        .delete(manualBusyDays)
        .where(
          and(
            eq(manualBusyDays.userId, userId),
            eq(manualBusyDays.date, date),
          ),
        );
    },

    async listEventsOverlapping(
      startUtc: Date,
      endUtc: Date,
    ): Promise<CoupleEventRecord[]> {
      const rows = await db
        .select({
          id: coupleEvents.id,
          title: coupleEvents.title,
          description: coupleEvents.description,
          location: coupleEvents.location,
          startsAt: coupleEvents.startsAt,
          endsAt: coupleEvents.endsAt,
          allDay: coupleEvents.allDay,
          linkedIdeaId: coupleEvents.linkedIdeaId,
          createdByUserId: coupleEvents.createdByUserId,
          createdByUsername: users.username,
          googleEventIdThiago: coupleEvents.googleEventIdThiago,
          googleEventIdNathaly: coupleEvents.googleEventIdNathaly,
          createdAt: coupleEvents.createdAt,
          updatedAt: coupleEvents.updatedAt,
        })
        .from(coupleEvents)
        .innerJoin(users, eq(coupleEvents.createdByUserId, users.id))
        .where(
          and(
            lt(coupleEvents.startsAt, endUtc),
            gt(coupleEvents.endsAt, startUtc),
          ),
        )
        .orderBy(asc(coupleEvents.startsAt), asc(coupleEvents.id));

      return rows.map((row) => ({
        ...row,
        createdByUsername: parseCoupleUsername(row.createdByUsername),
      }));
    },

    findEventById,

    async createEvent(
      input: CreateCoupleEventRecordInput,
    ): Promise<CoupleEventRecord> {
      const [inserted] = await db
        .insert(coupleEvents)
        .values({
          title: input.title,
          description: input.description,
          location: input.location,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          allDay: input.allDay,
          linkedIdeaId: input.linkedIdeaId,
          createdByUserId: input.createdByUserId,
        })
        .returning({ id: coupleEvents.id });

      if (!inserted) {
        throw new Error('Failed to create couple event');
      }
      const created = await findEventById(inserted.id);
      if (!created) {
        throw new Error('Failed to reload created couple event');
      }
      return created;
    },

    async updateEvent(
      id: string,
      input: UpdateCoupleEventRecordInput,
    ): Promise<CoupleEventRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const updates: Partial<typeof coupleEvents.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (input.title !== undefined) updates.title = input.title;
      if (input.description !== undefined)
        updates.description = input.description;
      if (input.location !== undefined) updates.location = input.location;
      if (input.startsAt !== undefined) updates.startsAt = input.startsAt;
      if (input.endsAt !== undefined) updates.endsAt = input.endsAt;
      if (input.allDay !== undefined) updates.allDay = input.allDay;
      if (input.linkedIdeaId !== undefined)
        updates.linkedIdeaId = input.linkedIdeaId;

      const updated = await db
        .update(coupleEvents)
        .set(updates)
        .where(eq(coupleEvents.id, id))
        .returning({ id: coupleEvents.id });

      if (updated.length === 0) {
        return null;
      }
      return findEventById(id);
    },

    async updateEventGoogleIds(
      id: string,
      googleIds: {
        googleEventIdThiago?: string | null;
        googleEventIdNathaly?: string | null;
      },
    ): Promise<CoupleEventRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const updates: Partial<typeof coupleEvents.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (googleIds.googleEventIdThiago !== undefined) {
        updates.googleEventIdThiago = googleIds.googleEventIdThiago;
      }
      if (googleIds.googleEventIdNathaly !== undefined) {
        updates.googleEventIdNathaly = googleIds.googleEventIdNathaly;
      }

      const updated = await db
        .update(coupleEvents)
        .set(updates)
        .where(eq(coupleEvents.id, id))
        .returning({ id: coupleEvents.id });

      if (updated.length === 0) {
        return null;
      }
      return findEventById(id);
    },

    async deleteEvent(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      const deleted = await db
        .delete(coupleEvents)
        .where(eq(coupleEvents.id, id))
        .returning({ id: coupleEvents.id });
      return deleted.length > 0;
    },

    async findNextUpcomingEvent(
      now: Date,
    ): Promise<NextUpcomingEventDto | null> {
      const [row] = await db
        .select({
          id: coupleEvents.id,
          title: coupleEvents.title,
          startsAt: coupleEvents.startsAt,
          endsAt: coupleEvents.endsAt,
          allDay: coupleEvents.allDay,
          location: coupleEvents.location,
        })
        .from(coupleEvents)
        .where(gte(coupleEvents.startsAt, now))
        .orderBy(asc(coupleEvents.startsAt), asc(coupleEvents.id))
        .limit(1);

      if (!row) {
        return null;
      }
      return {
        id: row.id,
        title: row.title,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        allDay: row.allDay,
        location: row.location,
      };
    },
  };
}

/**
 * Couple Calendar service supporting Google OAuth2 (CSRF-signed state + AES-256-GCM
 * encrypted refresh tokens), anonymized 5-min cached `freeBusy` availability,
 * manual busy days, couple free windows, and fault-tolerant dual-calendar sync.
 */
export function createCalendarService(
  repo: CalendarRepository,
  options: CalendarServiceOptions,
): CalendarService {
  const {
    env,
    googleClient,
    pushService,
    findAccessibleIdeaById,
    listCounters,
  } = options;
  const nowFn = options.now ?? (() => new Date());

  const freeBusyCache = new Map<
    string,
    { expiresAtMs: number; busy: { start: string; end: string }[] }
  >();
  const eventsCache = new Map<
    string,
    { expiresAtMs: number; events: GoogleCalendarRawEvent[] }
  >();

  function cachePrefixForUser(userId: string): string {
    return `${userId}|`;
  }

  function buildFreeBusyCacheKey(
    userId: string,
    month: string,
    timeZone: string,
    calendarIds: readonly string[],
  ): string {
    const sortedIds = [...new Set(calendarIds)].sort().join(',');
    return `${userId}|${month}|${timeZone}|${sortedIds}`;
  }

  function invalidateUserCache(userId: string): void {
    const prefix = cachePrefixForUser(userId);
    for (const key of freeBusyCache.keys()) {
      if (key.startsWith(prefix)) {
        freeBusyCache.delete(key);
      }
    }
    for (const key of eventsCache.keys()) {
      if (key.startsWith(prefix)) {
        eventsCache.delete(key);
      }
    }
  }

  async function assertLinkedIdeaAccessible(
    linkedIdeaId: string | null | undefined,
    viewerUserId: string,
  ): Promise<void> {
    if (linkedIdeaId === undefined || linkedIdeaId === null) {
      return;
    }
    if (!isUuid(linkedIdeaId) || !findAccessibleIdeaById) {
      throw new CalendarValidationError(
        'Ideia vinculada inválida ou inacessível',
      );
    }
    const found = await findAccessibleIdeaById(linkedIdeaId, viewerUserId);
    if (!found) {
      throw new CalendarValidationError(
        'Ideia vinculada inválida ou inacessível',
      );
    }
    if (found.isSecret === true) {
      throw new CalendarValidationError(
        'Ideias secretas não podem ser vinculadas à agenda compartilhada',
      );
    }
  }

  async function notifyPartnerSafely(
    senderId: string,
    title: string,
    body: string,
  ): Promise<void> {
    if (!pushService) {
      return;
    }
    try {
      const coupleUsers = await repo.listCoupleUsers();
      const partner = coupleUsers.find((u) => u.id !== senderId);
      if (!partner) {
        return;
      }
      await pushService.notifyPartner({
        senderId,
        recipientId: partner.id,
        title,
        body,
        category: 'calendar_event',
        deepLink: CALENDAR_DEEP_LINK,
      });
    } catch {
      // Push delivery failures must never break calendar event CRUD.
    }
  }

  async function getPartnerIntegrationsOrdered(): Promise<
    Array<{
      username: CoupleUsername;
      user: CalendarUserSummary;
      integration: GoogleIntegrationRecord | null;
    }>
  > {
    const coupleUsers = await repo.listCoupleUsers();
    const integrations = await repo.listGoogleIntegrations();
    const integrationByUserId = new Map(
      integrations.map((item) => [item.userId, item]),
    );
    const userByUsername = new Map(
      coupleUsers.map((user) => [user.username, user]),
    );

    const ordered: Array<{
      username: CoupleUsername;
      user: CalendarUserSummary;
      integration: GoogleIntegrationRecord | null;
    }> = [];
    for (const username of COUPLE_USERNAMES) {
      const user = userByUsername.get(username);
      if (!user) continue;
      ordered.push({
        username,
        user,
        integration: integrationByUserId.get(user.id) ?? null,
      });
    }
    return ordered;
  }

  const service: CalendarService = {
    createGoogleAuthUrl(userId: string): { url: string } {
      if (!googleClient.isConfigured()) {
        throw new CalendarConfigError();
      }
      const state = googleClient.createSignedOAuthState(
        userId,
        nowFn().getTime(),
      );
      return { url: googleClient.buildAuthUrl(state) };
    },

    async handleGoogleOAuthCallback(input): Promise<string> {
      const state = input.state?.trim() ?? '';
      if (
        !state ||
        !googleClient.verifySignedOAuthState(
          state,
          input.userId,
          nowFn().getTime(),
        )
      ) {
        throw new CalendarStateError();
      }

      if (input.error || !input.code || !input.code.trim()) {
        return GOOGLE_ERROR_REDIRECT;
      }

      if (!googleClient.isConfigured()) {
        return GOOGLE_ERROR_REDIRECT;
      }

      try {
        const exchange = await googleClient.exchangeCode(input.code.trim());
        const existing = await repo.findGoogleIntegrationByUserId(input.userId);
        const rawRefreshToken = exchange.refreshToken.trim();

        let encryptedRefreshToken: string;
        if (rawRefreshToken.length > 0) {
          encryptedRefreshToken = encryptSecret(
            rawRefreshToken,
            env.ENCRYPTION_KEY,
          );
        } else if (existing?.encryptedRefreshToken) {
          encryptedRefreshToken = existing.encryptedRefreshToken;
        } else {
          return GOOGLE_ERROR_REDIRECT;
        }

        await repo.upsertGoogleIntegration({
          userId: input.userId,
          email: exchange.email,
          encryptedRefreshToken,
        });
        invalidateUserCache(input.userId);
        return GOOGLE_CONNECTED_REDIRECT;
      } catch {
        return GOOGLE_ERROR_REDIRECT;
      }
    },

    async disconnectGoogle(userId: string): Promise<{ ok: true }> {
      await repo.deleteGoogleIntegration(userId);
      invalidateUserCache(userId);
      return { ok: true };
    },

    async getGoogleStatus(userId: string): Promise<GoogleCalendarStatusDto> {
      const configured = googleClient.isConfigured();
      const [orderedPartners, windows] = await Promise.all([
        getPartnerIntegrationsOrdered(),
        repo.getWindows(),
      ]);

      const integrationByUsername = new Map(
        orderedPartners.map((p) => [p.username, p.integration]),
      );
      const partners = COUPLE_USERNAMES.map((username) => {
        const integration = integrationByUsername.get(username) ?? null;
        return {
          username,
          connected: Boolean(integration),
          email: integration?.email ?? null,
        };
      });

      const currentEntry = orderedPartners.find((p) => p.user.id === userId);
      const currentIntegration = currentEntry?.integration ?? null;

      let calendars: GoogleCalendarListItem[] = [];
      let calendarsError = false;
      if (currentIntegration && configured) {
        try {
          const refreshToken = decryptSecret(
            currentIntegration.encryptedRefreshToken,
            env.ENCRYPTION_KEY,
          );
          calendars = await googleClient.listCalendars(refreshToken);
        } catch {
          calendars = [];
          calendarsError = true;
        }
      }

      return {
        configured,
        partners,
        targetCalendarId: currentIntegration?.targetCalendarId ?? null,
        freebusyCalendarIds: currentIntegration?.freebusyCalendarIds ?? [],
        shareEventTitles: currentIntegration?.shareEventTitles ?? true,
        calendars,
        calendarsError,
        windows,
      };
    },

    async updateGooglePreferences(
      userId: string,
      input: UpdateGoogleCalendarPrefsInput,
    ): Promise<GoogleCalendarStatusDto> {
      const normalized = {
        targetCalendarId: input.targetCalendarId.trim(),
        freebusyCalendarIds: normalizeCalendarIdList(input.freebusyCalendarIds),
        ...(input.shareEventTitles !== undefined
          ? { shareEventTitles: input.shareEventTitles }
          : {}),
      };
      const updated = await repo.updateGooglePreferences(userId, normalized);
      if (!updated) {
        throw new CalendarNotFoundError('Conta Google não conectada');
      }
      invalidateUserCache(userId);
      return service.getGoogleStatus(userId);
    },

    async updateWindows(
      input: CoupleWindowSettings,
    ): Promise<CoupleWindowSettings> {
      return repo.upsertWindows(input);
    },

    async getMonthCalendar(input): Promise<CalendarMonthResponseDto> {
      if (!isValidYearMonth(input.month)) {
        throw new CalendarValidationError('Mês inválido. Use YYYY-MM');
      }
      const timezone = resolveSafeTimezone(input.tz);
      const monthDays = buildMonthDays(input.month, timezone);
      const firstDay = monthDays[0]!;
      const lastDay = monthDays[monthDays.length - 1]!;
      const monthStartUtc = new Date(firstDay.startUtcMs);
      const monthEndUtc = new Date(lastDay.endUtcMs);

      // Widen DB query by 1 day on each edge so all-day events stored at UTC midnight are included.
      const eventQueryStart = new Date(
        firstDay.startUtcMs - 24 * 60 * 60 * 1000,
      );
      const eventQueryEnd = new Date(lastDay.endUtcMs + 24 * 60 * 60 * 1000);

      const [windows, orderedPartners, manualBusyRows, events, allCounters] =
        await Promise.all([
          repo.getWindows(),
          getPartnerIntegrationsOrdered(),
          repo.listManualBusyDays(firstDay.date, lastDay.date),
          repo.listEventsOverlapping(eventQueryStart, eventQueryEnd),
          listCounters ? listCounters().catch(() => []) : Promise.resolve([]),
        ]);

      const syncedIdsByPartner: Record<CoupleUsername, Set<string>> = {
        thiago: new Set(
          events
            .map((e) => e.googleEventIdThiago)
            .filter((id): id is string => Boolean(id)),
        ),
        nathaly: new Set(
          events
            .map((e) => e.googleEventIdNathaly)
            .filter((id): id is string => Boolean(id)),
        ),
      };

      const googleWarnings: string[] = [];
      const googleBusyMs: Array<{ startMs: number; endMs: number }> = [];
      const googlePartnerEvents: Array<{
        ownerUsername: CoupleUsername;
        shareEventTitles: boolean;
        event: GoogleCalendarRawEvent;
      }> = [];
      const googleHolidayEvents: GoogleCalendarRawEvent[] = [];
      const nowMs = nowFn().getTime();
      const configured = googleClient.isConfigured();

      for (const entry of orderedPartners) {
        if (!entry.integration) {
          continue;
        }
        const label = PARTNER_LABELS[entry.username];
        if (!configured) {
          googleWarnings.push(
            `Google Agenda de ${label} indisponível no servidor.`,
          );
          continue;
        }
        const calendarIds = normalizeCalendarIdList(
          entry.integration.freebusyCalendarIds,
        );
        if (calendarIds.length === 0) {
          continue;
        }

        // Exclude Google holiday calendars from freeBusy so holidays never mark a day busy.
        const busyCalendarIds = calendarIds.filter(
          (id) => !isHolidayCalendarId(id),
        );

        let refreshToken: string | null = null;
        const getRefreshToken = (): string => {
          if (refreshToken === null) {
            refreshToken = decryptSecret(
              entry.integration!.encryptedRefreshToken,
              env.ENCRYPTION_KEY,
            );
          }
          return refreshToken;
        };

        if (busyCalendarIds.length > 0) {
          const cacheKey = buildFreeBusyCacheKey(
            entry.user.id,
            input.month,
            timezone,
            busyCalendarIds,
          );
          const cached = freeBusyCache.get(cacheKey);
          let slots: { start: string; end: string }[] | null = null;

          if (cached && cached.expiresAtMs > nowMs && !input.refresh) {
            slots = cached.busy;
          } else {
            try {
              slots = await googleClient.queryFreeBusy(getRefreshToken(), {
                timeMin: monthStartUtc.toISOString(),
                timeMax: monthEndUtc.toISOString(),
                calendarIds: busyCalendarIds,
              });
              freeBusyCache.set(cacheKey, {
                expiresAtMs: nowMs + FREEBUSY_CACHE_TTL_MS,
                busy: slots,
              });
            } catch {
              googleWarnings.push(
                `Não foi possível consultar a agenda Google de ${label}.`,
              );
            }
          }

          if (slots) {
            for (const slot of slots) {
              const startMs = Date.parse(slot.start);
              const endMs = Date.parse(slot.end);
              if (
                Number.isFinite(startMs) &&
                Number.isFinite(endMs) &&
                endMs > startMs
              ) {
                googleBusyMs.push({ startMs, endMs });
              }
            }
          }
        }

        const eventsCacheKey = buildFreeBusyCacheKey(
          entry.user.id,
          input.month,
          timezone,
          calendarIds,
        );
        const cachedEvents = eventsCache.get(eventsCacheKey);
        let rawEvents: GoogleCalendarRawEvent[] | null = null;

        if (cachedEvents && cachedEvents.expiresAtMs > nowMs && !input.refresh) {
          rawEvents = cachedEvents.events;
        } else {
          try {
            rawEvents = await googleClient.listEvents(getRefreshToken(), {
              timeMin: monthStartUtc.toISOString(),
              timeMax: monthEndUtc.toISOString(),
              calendarIds,
            });
            eventsCache.set(eventsCacheKey, {
              expiresAtMs: nowMs + FREEBUSY_CACHE_TTL_MS,
              events: rawEvents,
            });
          } catch {
            googleWarnings.push(
              `Não foi possível listar os compromissos do Google Agenda de ${label}.`,
            );
          }
        }

        if (rawEvents) {
          const syncedIds = syncedIdsByPartner[entry.username];
          const seenEventKeys = new Set<string>();
          for (const rawEv of rawEvents) {
            if (rawEv.isHolidayCalendar) {
              googleHolidayEvents.push(rawEv);
              continue;
            }
            if (syncedIds.has(rawEv.id)) {
              continue;
            }
            const dedupeKey = `${rawEv.id}|${rawEv.startsAt}`;
            if (seenEventKeys.has(dedupeKey)) {
              continue;
            }
            seenEventKeys.add(dedupeKey);
            googlePartnerEvents.push({
              ownerUsername: entry.username,
              shareEventTitles: entry.integration.shareEventTitles,
              event: rawEv,
            });
          }
        }
      }

      const monthYear = Number(input.month.slice(0, 4));
      const brazilHolidaysByDate = new Map<string, string[]>();
      for (const holiday of getBrazilianNationalHolidays(monthYear)) {
        const list = brazilHolidaysByDate.get(holiday.date) ?? [];
        list.push(holiday.name);
        brazilHolidaysByDate.set(holiday.date, list);
      }

      const manualBusyByDate = new Map<string, Set<CoupleUsername>>();
      for (const row of manualBusyRows) {
        let set = manualBusyByDate.get(row.date);
        if (!set) {
          set = new Set<CoupleUsername>();
          manualBusyByDate.set(row.date, set);
        }
        set.add(row.username);
      }

      const weekdayStartMin = parseHhmmToMinutes(windows.weekdayFreeStart);
      const weekdayEndMin = parseHhmmToMinutes(windows.weekdayFreeEnd);
      const weekendStartMin = parseHhmmToMinutes(windows.weekendFreeStart);
      const weekendEndMin = parseHhmmToMinutes(windows.weekendFreeEnd);

      const days: CalendarDaySummary[] = monthDays.map((day) => {
        const busyIntervals: MinuteInterval[] = [];
        const manualUsers = COUPLE_USERNAMES.filter((u) =>
          manualBusyByDate.get(day.date)?.has(u),
        );
        if (manualUsers.length > 0) {
          busyIntervals.push({ startMin: 0, endMin: MINUTES_PER_DAY });
        }

        for (const busy of googleBusyMs) {
          const interval = computeDayOverlapInterval(
            busy.startMs,
            busy.endMs,
            day.startUtcMs,
            day.endUtcMs,
            timezone,
          );
          if (interval) {
            busyIntervals.push(interval);
          }
        }

        const dayEvents: CoupleEventDto[] = [];
        for (const event of events) {
          if (event.allDay) {
            if (eventMatchesAllDayDate(event, day.date, timezone)) {
              dayEvents.push(toCoupleEventDto(event));
              busyIntervals.push({ startMin: 0, endMin: MINUTES_PER_DAY });
            }
          } else {
            const interval = computeDayOverlapInterval(
              event.startsAt.getTime(),
              event.endsAt.getTime(),
              day.startUtcMs,
              day.endUtcMs,
              timezone,
            );
            if (interval) {
              dayEvents.push(toCoupleEventDto(event));
              busyIntervals.push(interval);
            }
          }
        }

        const dayHolidays: CalendarHolidayDto[] = [];
        const seenHolidayKeys = new Set<string>();
        for (const brName of brazilHolidaysByDate.get(day.date) ?? []) {
          const key = normalizeHolidayKey(brName);
          if (!key || seenHolidayKeys.has(key)) continue;
          seenHolidayKeys.add(key);
          dayHolidays.push({ name: brName, source: 'brazil' });
        }
        for (const gHoliday of googleHolidayEvents) {
          const matchesDay = gHoliday.allDay
            ? eventMatchesAllDayDate(gHoliday, day.date, timezone)
            : Boolean(
                computeDayOverlapInterval(
                  Date.parse(gHoliday.startsAt),
                  Date.parse(gHoliday.endsAt),
                  day.startUtcMs,
                  day.endUtcMs,
                  timezone,
                ),
              );
          if (!matchesDay) continue;
          const key = normalizeHolidayKey(gHoliday.summary);
          if (!key || seenHolidayKeys.has(key)) continue;
          seenHolidayKeys.add(key);
          dayHolidays.push({ name: gHoliday.summary, source: 'google' });
        }

        const dayGoogleEvents: GoogleCalendarEventDto[] = [];
        for (const item of googlePartnerEvents) {
          const ev = item.event;
          const matchesDay = ev.allDay
            ? eventMatchesAllDayDate(ev, day.date, timezone)
            : Boolean(
                computeDayOverlapInterval(
                  Date.parse(ev.startsAt),
                  Date.parse(ev.endsAt),
                  day.startUtcMs,
                  day.endUtcMs,
                  timezone,
                ),
              );
          if (!matchesDay) continue;
          const canSeeTitle =
            item.shareEventTitles ||
            (input.viewerUsername !== undefined &&
              item.ownerUsername === input.viewerUsername);
          dayGoogleEvents.push({
            id: `${item.ownerUsername}:${ev.id}`,
            ownerUsername: item.ownerUsername,
            title: canSeeTitle ? ev.summary : 'Ocupado',
            startsAt: ev.startsAt,
            endsAt: ev.endsAt,
            allDay: ev.allDay,
            location: canSeeTitle ? ev.location : null,
            hiddenTitle: !canSeeTitle,
          });
        }
        dayGoogleEvents.sort((a, b) => {
          if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
          return (
            Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
            a.ownerUsername.localeCompare(b.ownerUsername)
          );
        });

        const dayCounters = resolveCountersForCalendarDate(
          allCounters,
          day.date,
        );

        const isWeekendOrHoliday =
          isWeekendIsoDate(day.date) || dayHolidays.length > 0;
        const kind = classifyCalendarDay({
          hasCoupleEvent: dayEvents.length > 0,
          busyIntervals,
          coupleWindowStartMin: isWeekendOrHoliday
            ? weekendStartMin
            : weekdayStartMin,
          coupleWindowEndMin: isWeekendOrHoliday
            ? weekendEndMin
            : weekdayEndMin,
        });
        const freeWindows = computeFreeIntervals(
          0,
          MINUTES_PER_DAY,
          busyIntervals,
        ).map((interval) => ({
          start: formatMinutesToHhmm(interval.startMin),
          end: formatMinutesToHhmm(interval.endMin),
        }));

        return {
          date: day.date,
          kind,
          freeWindows,
          events: dayEvents,
          googleEvents: dayGoogleEvents,
          counters: dayCounters,
          holidays: dayHolidays,
          manualBusyBy: manualUsers,
        };
      });

      return {
        month: input.month,
        timezone,
        windows,
        days,
        googleWarnings,
      };
    },

    async setManualBusyDay(
      userId: string,
      date: string,
      note?: string | null,
    ): Promise<{ ok: true; date: string }> {
      if (!isValidIsoDate(date)) {
        throw new CalendarValidationError('Data inválida. Use YYYY-MM-DD');
      }
      await repo.upsertManualBusyDay(userId, date, note ?? null);
      return { ok: true, date };
    },

    async clearManualBusyDay(
      userId: string,
      date: string,
    ): Promise<{ ok: true; date: string }> {
      if (!isValidIsoDate(date)) {
        throw new CalendarValidationError('Data inválida. Use YYYY-MM-DD');
      }
      await repo.deleteManualBusyDay(userId, date);
      return { ok: true, date };
    },

    async createEvent(
      authUser: AuthUser,
      input: CreateCoupleEventInput,
    ): Promise<CalendarEventMutationResult> {
      await assertLinkedIdeaAccessible(input.linkedIdeaId, authUser.id);
      const rawStartsAt = new Date(input.startsAt);
      const rawEndsAt = new Date(input.endsAt);
      if (rawEndsAt.getTime() <= rawStartsAt.getTime()) {
        throw new CalendarValidationError(
          'Horário de término deve ser posterior ao início',
        );
      }

      let startsAt = rawStartsAt;
      let endsAt = rawEndsAt;
      if (input.allDay) {
        const { startDate, endDateExclusive } = resolveAllDayDateBounds(
          input.startsAt,
          input.endsAt,
          DEFAULT_CALENDAR_TIMEZONE,
        );
        startsAt = new Date(`${startDate}T00:00:00.000Z`);
        endsAt = new Date(`${endDateExclusive}T00:00:00.000Z`);
      }

      let record = await repo.createEvent({
        title: input.title,
        description: input.description ?? null,
        location: input.location ?? null,
        startsAt,
        endsAt,
        allDay: input.allDay,
        linkedIdeaId: input.linkedIdeaId ?? null,
        createdByUserId: authUser.id,
      });

      const syncWarnings: string[] = [];
      const googleIds: {
        googleEventIdThiago?: string | null;
        googleEventIdNathaly?: string | null;
      } = {};
      const payload = toGoogleEventPayload(record);
      const orderedPartners = await getPartnerIntegrationsOrdered();

      if (googleClient.isConfigured()) {
        for (const entry of orderedPartners) {
          if (!entry.integration) {
            continue;
          }
          const label = PARTNER_LABELS[entry.username];
          try {
            const refreshToken = decryptSecret(
              entry.integration.encryptedRefreshToken,
              env.ENCRYPTION_KEY,
            );
            const googleEventId = await googleClient.createEvent(
              refreshToken,
              entry.integration.targetCalendarId,
              payload,
            );
            if (entry.username === 'thiago') {
              googleIds.googleEventIdThiago = googleEventId;
            } else {
              googleIds.googleEventIdNathaly = googleEventId;
            }
            invalidateUserCache(entry.user.id);
          } catch {
            syncWarnings.push(
              `Não foi possível sincronizar com o Google Agenda de ${label}.`,
            );
          }
        }
      }

      if (
        googleIds.googleEventIdThiago !== undefined ||
        googleIds.googleEventIdNathaly !== undefined
      ) {
        const updated = await repo.updateEventGoogleIds(record.id, googleIds);
        if (updated) {
          record = updated;
        }
      }

      await notifyPartnerSafely(
        authUser.id,
        'Novo evento na agenda',
        `${authUser.displayName} marcou "${record.title}" para ${formatEventDateForPush(record.startsAt, record.allDay)}.`,
      );

      return {
        event: toCoupleEventDto(record),
        syncWarnings,
      };
    },

    async updateEvent(
      id: string,
      authUser: AuthUser,
      input: UpdateCoupleEventInput,
    ): Promise<CalendarEventMutationResult> {
      const existing = await repo.findEventById(id);
      if (!existing) {
        throw new CalendarNotFoundError();
      }
      if (input.linkedIdeaId !== undefined) {
        await assertLinkedIdeaAccessible(input.linkedIdeaId, authUser.id);
      }

      const rawMergedStartsAt = input.startsAt
        ? new Date(input.startsAt)
        : existing.startsAt;
      const rawMergedEndsAt = input.endsAt
        ? new Date(input.endsAt)
        : existing.endsAt;
      if (rawMergedEndsAt.getTime() <= rawMergedStartsAt.getTime()) {
        throw new CalendarValidationError(
          'Horário de término deve ser posterior ao início',
        );
      }

      const nextAllDay = input.allDay ?? existing.allDay;
      let nextStartsAt = input.startsAt ? rawMergedStartsAt : undefined;
      let nextEndsAt = input.endsAt ? rawMergedEndsAt : undefined;
      if (nextAllDay && (input.startsAt || input.endsAt || !existing.allDay)) {
        let startDate: string;
        let endDateExclusive: string;

        if (existing.allDay) {
          const existingBounds = resolveAllDayDateBounds(
            existing.startsAt.toISOString(),
            existing.endsAt.toISOString(),
            DEFAULT_CALENDAR_TIMEZONE,
          );
          startDate = input.startsAt
            ? parseAllDayStartDate(input.startsAt, DEFAULT_CALENDAR_TIMEZONE)
            : existingBounds.startDate;
          endDateExclusive = input.endsAt
            ? parseAllDayEndDateExclusive(
                input.endsAt,
                DEFAULT_CALENDAR_TIMEZONE,
              )
            : existingBounds.endDateExclusive;
          if (endDateExclusive <= startDate) {
            throw new CalendarValidationError(
              'Horário de término deve ser posterior ao início',
            );
          }
        } else {
          const resolved = resolveAllDayDateBounds(
            input.startsAt ?? existing.startsAt.toISOString(),
            input.endsAt ?? existing.endsAt.toISOString(),
            DEFAULT_CALENDAR_TIMEZONE,
          );
          startDate = resolved.startDate;
          endDateExclusive = resolved.endDateExclusive;
        }

        nextStartsAt = new Date(`${startDate}T00:00:00.000Z`);
        nextEndsAt = new Date(`${endDateExclusive}T00:00:00.000Z`);
      }

      let record = await repo.updateEvent(id, {
        title: input.title,
        description: input.description,
        location: input.location,
        startsAt: nextStartsAt,
        endsAt: nextEndsAt,
        allDay: input.allDay,
        linkedIdeaId: input.linkedIdeaId,
      });
      if (!record) {
        throw new CalendarNotFoundError();
      }

      const syncWarnings: string[] = [];
      const newGoogleIds: {
        googleEventIdThiago?: string | null;
        googleEventIdNathaly?: string | null;
      } = {};
      const payload = toGoogleEventPayload(record);
      const orderedPartners = await getPartnerIntegrationsOrdered();

      if (googleClient.isConfigured()) {
        for (const entry of orderedPartners) {
          if (!entry.integration) {
            continue;
          }
          const label = PARTNER_LABELS[entry.username];
          const existingGoogleId =
            entry.username === 'thiago'
              ? record.googleEventIdThiago
              : record.googleEventIdNathaly;

          try {
            const refreshToken = decryptSecret(
              entry.integration.encryptedRefreshToken,
              env.ENCRYPTION_KEY,
            );
            if (existingGoogleId) {
              await googleClient.updateEvent(
                refreshToken,
                entry.integration.targetCalendarId,
                existingGoogleId,
                payload,
              );
            } else {
              const createdGoogleId = await googleClient.createEvent(
                refreshToken,
                entry.integration.targetCalendarId,
                payload,
              );
              if (entry.username === 'thiago') {
                newGoogleIds.googleEventIdThiago = createdGoogleId;
              } else {
                newGoogleIds.googleEventIdNathaly = createdGoogleId;
              }
            }
            invalidateUserCache(entry.user.id);
          } catch {
            syncWarnings.push(
              `Não foi possível atualizar o Google Agenda de ${label}.`,
            );
          }
        }
      }

      if (
        newGoogleIds.googleEventIdThiago !== undefined ||
        newGoogleIds.googleEventIdNathaly !== undefined
      ) {
        const synced = await repo.updateEventGoogleIds(record.id, newGoogleIds);
        if (synced) {
          record = synced;
        }
      }

      await notifyPartnerSafely(
        authUser.id,
        'Evento atualizado na agenda',
        `${authUser.displayName} atualizou "${record.title}" (${formatEventDateForPush(record.startsAt, record.allDay)}).`,
      );

      return {
        event: toCoupleEventDto(record),
        syncWarnings,
      };
    },

    async deleteEvent(
      id: string,
      authUser: AuthUser,
    ): Promise<{ ok: true; syncWarnings: string[] }> {
      const existing = await repo.findEventById(id);
      if (!existing) {
        throw new CalendarNotFoundError();
      }

      const deleted = await repo.deleteEvent(id);
      if (!deleted) {
        throw new CalendarNotFoundError();
      }

      const syncWarnings: string[] = [];
      const orderedPartners = await getPartnerIntegrationsOrdered();

      if (googleClient.isConfigured()) {
        for (const entry of orderedPartners) {
          if (!entry.integration) {
            continue;
          }
          const googleEventId =
            entry.username === 'thiago'
              ? existing.googleEventIdThiago
              : existing.googleEventIdNathaly;
          if (!googleEventId) {
            continue;
          }
          const label = PARTNER_LABELS[entry.username];
          try {
            const refreshToken = decryptSecret(
              entry.integration.encryptedRefreshToken,
              env.ENCRYPTION_KEY,
            );
            await googleClient.deleteEvent(
              refreshToken,
              entry.integration.targetCalendarId,
              googleEventId,
            );
            invalidateUserCache(entry.user.id);
          } catch {
            syncWarnings.push(
              `Não foi possível remover o evento do Google Agenda de ${label}.`,
            );
          }
        }
      }

      await notifyPartnerSafely(
        authUser.id,
        'Evento removido da agenda',
        `${authUser.displayName} removeu "${existing.title}" da agenda.`,
      );

      return { ok: true, syncWarnings };
    },

    async getNextUpcomingEvent(
      now?: Date,
    ): Promise<NextUpcomingEventDto | null> {
      return repo.findNextUpcomingEvent(now ?? nowFn());
    },
  };

  return service;
}
