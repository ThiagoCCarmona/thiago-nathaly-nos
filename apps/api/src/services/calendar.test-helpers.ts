import { randomUUID } from 'node:crypto';
import {
  COUPLE_USERNAMES,
  type CoupleUsername,
  type CoupleWindowSettings,
  type UpdateGoogleCalendarPrefsInput,
} from '@nos/shared';
import type { StoredUser } from './auth.service.js';
import type {
  CalendarRepository,
  CalendarUserSummary,
  CoupleEventRecord,
  CreateCoupleEventRecordInput,
  GoogleIntegrationRecord,
  ManualBusyDayRecord,
  NextUpcomingEventDto,
  UpdateCoupleEventRecordInput,
} from './calendar.service.js';

export interface InMemoryCalendarRepositoryOptions {
  getUsers: () => StoredUser[];
  now?: () => Date;
}

/** In-memory CalendarRepository test double mirroring PostgreSQL behavior. */
export function createInMemoryCalendarRepository(
  options: InMemoryCalendarRepositoryOptions,
): CalendarRepository {
  const nowFn = options.now ?? (() => new Date());
  let windows: CoupleWindowSettings = {
    weekdayFreeStart: '18:00',
    weekdayFreeEnd: '23:00',
    weekendFreeStart: '09:00',
    weekendFreeEnd: '23:00',
  };

  const integrations = new Map<string, GoogleIntegrationRecord>();
  const manualBusy = new Map<string, { userId: string; date: string; note: string | null }>();
  const events = new Map<
    string,
    Omit<CoupleEventRecord, 'createdByUsername'>
  >();

  function getUsername(userId: string): CoupleUsername {
    const user = options.getUsers().find((u) => u.id === userId);
    if (!user || !(COUPLE_USERNAMES as readonly string[]).includes(user.username)) {
      throw new Error(`Unknown couple user: ${userId}`);
    }
    return user.username as CoupleUsername;
  }

  function hydrateEvent(
    raw: Omit<CoupleEventRecord, 'createdByUsername'>,
  ): CoupleEventRecord {
    return {
      ...raw,
      createdByUsername: getUsername(raw.createdByUserId),
    };
  }

  return {
    async listCoupleUsers(): Promise<CalendarUserSummary[]> {
      return options
        .getUsers()
        .filter((u) =>
          (COUPLE_USERNAMES as readonly string[]).includes(u.username),
        )
        .map((u) => ({
          id: u.id,
          username: u.username as CoupleUsername,
          displayName: u.displayName,
        }));
    },

    async getWindows(): Promise<CoupleWindowSettings> {
      return { ...windows };
    },

    async upsertWindows(
      next: CoupleWindowSettings,
    ): Promise<CoupleWindowSettings> {
      windows = { ...next };
      return { ...windows };
    },

    async listGoogleIntegrations(): Promise<GoogleIntegrationRecord[]> {
      return Array.from(integrations.values()).map((item) => ({
        ...item,
        freebusyCalendarIds: [...item.freebusyCalendarIds],
      }));
    },

    async findGoogleIntegrationByUserId(
      userId: string,
    ): Promise<GoogleIntegrationRecord | null> {
      const item = integrations.get(userId);
      if (!item) return null;
      return {
        ...item,
        freebusyCalendarIds: [...item.freebusyCalendarIds],
      };
    },

    async upsertGoogleIntegration(input): Promise<GoogleIntegrationRecord> {
      const existing = integrations.get(input.userId);
      const record: GoogleIntegrationRecord = {
        userId: input.userId,
        email: input.email,
        encryptedRefreshToken: input.encryptedRefreshToken,
        targetCalendarId:
          input.targetCalendarId ?? existing?.targetCalendarId ?? 'primary',
        freebusyCalendarIds: input.freebusyCalendarIds
          ? [...input.freebusyCalendarIds]
          : existing
            ? [...existing.freebusyCalendarIds]
            : ['primary'],
        shareEventTitles:
          input.shareEventTitles ?? existing?.shareEventTitles ?? true,
        updatedAt: nowFn(),
      };
      integrations.set(input.userId, record);
      return {
        ...record,
        freebusyCalendarIds: [...record.freebusyCalendarIds],
      };
    },

    async updateGooglePreferences(
      userId: string,
      input: UpdateGoogleCalendarPrefsInput,
    ): Promise<GoogleIntegrationRecord | null> {
      const existing = integrations.get(userId);
      if (!existing) return null;
      const updated: GoogleIntegrationRecord = {
        ...existing,
        targetCalendarId: input.targetCalendarId,
        freebusyCalendarIds: [...input.freebusyCalendarIds],
        shareEventTitles:
          input.shareEventTitles !== undefined
            ? input.shareEventTitles
            : existing.shareEventTitles,
        updatedAt: nowFn(),
      };
      integrations.set(userId, updated);
      return {
        ...updated,
        freebusyCalendarIds: [...updated.freebusyCalendarIds],
      };
    },

    async deleteGoogleIntegration(userId: string): Promise<boolean> {
      return integrations.delete(userId);
    },

    async listManualBusyDays(
      startDate: string,
      endDate: string,
    ): Promise<ManualBusyDayRecord[]> {
      const results: ManualBusyDayRecord[] = [];
      for (const entry of manualBusy.values()) {
        if (entry.date >= startDate && entry.date <= endDate) {
          results.push({
            userId: entry.userId,
            username: getUsername(entry.userId),
            date: entry.date,
            note: entry.note,
          });
        }
      }
      return results;
    },

    async upsertManualBusyDay(
      userId: string,
      date: string,
      note: string | null,
    ): Promise<void> {
      manualBusy.set(`${userId}:${date}`, { userId, date, note });
    },

    async deleteManualBusyDay(userId: string, date: string): Promise<void> {
      manualBusy.delete(`${userId}:${date}`);
    },

    async listEventsOverlapping(
      startUtc: Date,
      endUtc: Date,
    ): Promise<CoupleEventRecord[]> {
      const startMs = startUtc.getTime();
      const endMs = endUtc.getTime();
      return Array.from(events.values())
        .filter(
          (ev) => ev.startsAt.getTime() < endMs && ev.endsAt.getTime() > startMs,
        )
        .sort(
          (a, b) =>
            a.startsAt.getTime() - b.startsAt.getTime() ||
            a.id.localeCompare(b.id),
        )
        .map(hydrateEvent);
    },

    async findEventById(id: string): Promise<CoupleEventRecord | null> {
      const found = events.get(id);
      return found ? hydrateEvent(found) : null;
    },

    async createEvent(
      input: CreateCoupleEventRecordInput,
    ): Promise<CoupleEventRecord> {
      const timestamp = nowFn();
      const raw: Omit<CoupleEventRecord, 'createdByUsername'> = {
        id: randomUUID(),
        title: input.title,
        description: input.description,
        location: input.location,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        allDay: input.allDay,
        linkedIdeaId: input.linkedIdeaId,
        createdByUserId: input.createdByUserId,
        googleEventIdThiago: null,
        googleEventIdNathaly: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      events.set(raw.id, raw);
      return hydrateEvent(raw);
    },

    async updateEvent(
      id: string,
      input: UpdateCoupleEventRecordInput,
    ): Promise<CoupleEventRecord | null> {
      const existing = events.get(id);
      if (!existing) return null;
      const updated: Omit<CoupleEventRecord, 'createdByUsername'> = {
        ...existing,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(input.startsAt !== undefined ? { startsAt: input.startsAt } : {}),
        ...(input.endsAt !== undefined ? { endsAt: input.endsAt } : {}),
        ...(input.allDay !== undefined ? { allDay: input.allDay } : {}),
        ...(input.linkedIdeaId !== undefined
          ? { linkedIdeaId: input.linkedIdeaId }
          : {}),
        updatedAt: nowFn(),
      };
      events.set(id, updated);
      return hydrateEvent(updated);
    },

    async updateEventGoogleIds(
      id: string,
      googleIds: {
        googleEventIdThiago?: string | null;
        googleEventIdNathaly?: string | null;
      },
    ): Promise<CoupleEventRecord | null> {
      const existing = events.get(id);
      if (!existing) return null;
      const updated: Omit<CoupleEventRecord, 'createdByUsername'> = {
        ...existing,
        ...(googleIds.googleEventIdThiago !== undefined
          ? { googleEventIdThiago: googleIds.googleEventIdThiago }
          : {}),
        ...(googleIds.googleEventIdNathaly !== undefined
          ? { googleEventIdNathaly: googleIds.googleEventIdNathaly }
          : {}),
        updatedAt: nowFn(),
      };
      events.set(id, updated);
      return hydrateEvent(updated);
    },

    async deleteEvent(id: string): Promise<boolean> {
      return events.delete(id);
    },

    async findNextUpcomingEvent(
      now: Date,
    ): Promise<NextUpcomingEventDto | null> {
      const nowMs = now.getTime();
      const next = Array.from(events.values())
        .filter((ev) => ev.startsAt.getTime() >= nowMs)
        .sort(
          (a, b) =>
            a.startsAt.getTime() - b.startsAt.getTime() ||
            a.id.localeCompare(b.id),
        )[0];

      if (!next) return null;
      return {
        id: next.id,
        title: next.title,
        startsAt: next.startsAt.toISOString(),
        endsAt: next.endsAt.toISOString(),
        allDay: next.allDay,
        location: next.location,
      };
    },
  };
}
