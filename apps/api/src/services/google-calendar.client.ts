import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { calendar, type calendar_v3 } from '@googleapis/calendar';
import { type GoogleCalendarListItem } from '@nos/shared';
import { OAuth2Client } from 'google-auth-library';
import type { AppEnv } from '../config/env.js';

export const DEFAULT_CALENDAR_TIMEZONE = 'America/Sao_Paulo';

export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/userinfo.email',
] as const;

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_STATE_MAX_FUTURE_SKEW_MS = 30 * 1000;
const MAX_CALENDAR_LIST_PAGES = 5;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

export interface GoogleEventPayload {
  title: string;
  description?: string | null;
  location?: string | null;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timeZone?: string;
}

export interface GoogleCalendarClient {
  isConfigured(): boolean;
  createSignedOAuthState(userId: string, nowMs?: number): string;
  verifySignedOAuthState(
    state: string,
    expectedUserId: string,
    nowMs?: number,
  ): boolean;
  buildAuthUrl(state: string): string;
  /**
   * Exchanges an authorization code for tokens and the Google account email.
   * `refreshToken` is an empty string when Google omits `refresh_token` on re-consent.
   */
  exchangeCode(code: string): Promise<{ refreshToken: string; email: string }>;
  listCalendars(refreshToken: string): Promise<GoogleCalendarListItem[]>;
  queryFreeBusy(
    refreshToken: string,
    input: { timeMin: string; timeMax: string; calendarIds: string[] },
  ): Promise<{ start: string; end: string }[]>;
  createEvent(
    refreshToken: string,
    calendarId: string,
    event: GoogleEventPayload,
  ): Promise<string>;
  updateEvent(
    refreshToken: string,
    calendarId: string,
    googleEventId: string,
    event: GoogleEventPayload,
  ): Promise<void>;
  deleteEvent(
    refreshToken: string,
    calendarId: string,
    googleEventId: string,
  ): Promise<void>;
}

interface OAuthStatePayload {
  u: string;
  iat: number;
  n: string;
}

function addDaysToIsoDate(isoDate: string, days: number): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const dt = new Date(
    Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr) + days),
  );
  return dt.toISOString().slice(0, 10);
}

function getHttpErrorStatus(err: unknown): number | null {
  if (typeof err !== 'object' || err === null) {
    return null;
  }
  const rec = err as {
    code?: unknown;
    status?: unknown;
    response?: { status?: unknown };
  };
  if (typeof rec.status === 'number') return rec.status;
  if (typeof rec.code === 'number') return rec.code;
  if (typeof rec.response?.status === 'number') return rec.response.status;
  return null;
}

function toGoogleEventRequestBody(
  event: GoogleEventPayload,
): calendar_v3.Schema$Event {
  const timeZone = event.timeZone ?? DEFAULT_CALENDAR_TIMEZONE;
  if (event.allDay) {
    const startDate = event.startsAt.slice(0, 10);
    const rawEndDate = event.endsAt.slice(0, 10);
    const isExclusiveMidnight = /T00:00:00(?:\.000)?Z$/.test(event.endsAt);
    let endDate: string;
    if (rawEndDate > startDate) {
      endDate = isExclusiveMidnight
        ? rawEndDate
        : addDaysToIsoDate(rawEndDate, 1);
    } else {
      endDate = addDaysToIsoDate(startDate, 1);
    }

    return {
      summary: event.title,
      description: event.description ?? undefined,
      location: event.location ?? undefined,
      start: { date: startDate },
      end: { date: endDate },
    };
  }

  return {
    summary: event.title,
    description: event.description ?? undefined,
    location: event.location ?? undefined,
    start: { dateTime: event.startsAt, timeZone },
    end: { dateTime: event.endsAt, timeZone },
  };
}

/**
 * Factory for Google Calendar OAuth2, `freeBusy`, `calendarList`, and event
 * dual-sync operations. Creates a fresh OAuth2Client per call so tokens are
 * never shared across concurrent partner requests.
 */
export function createGoogleCalendarClient(
  env: Pick<
    AppEnv,
    | 'SESSION_SECRET'
    | 'GOOGLE_CLIENT_ID'
    | 'GOOGLE_CLIENT_SECRET'
    | 'GOOGLE_REDIRECT_URI'
  >,
): GoogleCalendarClient {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  const redirectUri = env.GOOGLE_REDIRECT_URI;
  const sessionSecret = env.SESSION_SECRET;
  const configured = Boolean(clientId && clientSecret && redirectUri);

  function assertConfigured(): void {
    if (!configured || !clientId || !clientSecret || !redirectUri) {
      throw new Error('Google Calendar OAuth não está configurado.');
    }
  }

  function createOAuthClient(refreshToken?: string): OAuth2Client {
    assertConfigured();
    const client = new OAuth2Client(clientId, clientSecret, redirectUri);
    if (refreshToken) {
      client.setCredentials({ refresh_token: refreshToken });
    }
    return client;
  }

  function signStatePayload(payloadB64: string): Buffer {
    return createHmac('sha256', sessionSecret)
      .update(payloadB64, 'utf8')
      .digest();
  }

  return {
    isConfigured(): boolean {
      return configured;
    },

    createSignedOAuthState(userId: string, nowMs: number = Date.now()): string {
      const payload: OAuthStatePayload = {
        u: userId,
        iat: nowMs,
        n: randomBytes(16).toString('base64url'),
      };
      const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString(
        'base64url',
      );
      const sigB64 = signStatePayload(payloadB64).toString('base64url');
      return `${payloadB64}.${sigB64}`;
    },

    verifySignedOAuthState(
      state: string,
      expectedUserId: string,
      nowMs: number = Date.now(),
    ): boolean {
      if (!state || !expectedUserId) {
        return false;
      }
      const parts = state.split('.');
      if (parts.length !== 2) {
        return false;
      }
      const [payloadB64, sigB64] = parts;
      if (
        !payloadB64 ||
        !sigB64 ||
        !BASE64URL_RE.test(payloadB64) ||
        !BASE64URL_RE.test(sigB64)
      ) {
        return false;
      }

      const expectedSigB64 = signStatePayload(payloadB64).toString('base64url');
      const providedSig = Buffer.from(sigB64, 'utf8');
      const expectedSig = Buffer.from(expectedSigB64, 'utf8');
      if (
        providedSig.length !== expectedSig.length ||
        !timingSafeEqual(providedSig, expectedSig)
      ) {
        return false;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(
          Buffer.from(payloadB64, 'base64url').toString('utf8'),
        );
      } catch {
        return false;
      }

      if (typeof parsed !== 'object' || parsed === null) {
        return false;
      }
      const payload = parsed as Partial<OAuthStatePayload>;
      if (
        payload.u !== expectedUserId ||
        typeof payload.iat !== 'number' ||
        !Number.isFinite(payload.iat) ||
        typeof payload.n !== 'string' ||
        payload.n.length === 0
      ) {
        return false;
      }

      if (
        nowMs - payload.iat > OAUTH_STATE_TTL_MS ||
        payload.iat - nowMs > OAUTH_STATE_MAX_FUTURE_SKEW_MS
      ) {
        return false;
      }

      return true;
    },

    buildAuthUrl(state: string): string {
      const client = createOAuthClient();
      return client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: true,
        scope: [...GOOGLE_CALENDAR_SCOPES],
        state,
      });
    },

    async exchangeCode(
      code: string,
    ): Promise<{ refreshToken: string; email: string }> {
      const client = createOAuthClient();
      const { tokens } = await client.getToken(code);
      client.setCredentials(tokens);

      let email: string | null = null;
      if (tokens.id_token && clientId) {
        try {
          const ticket = await client.verifyIdToken({
            idToken: tokens.id_token,
            audience: clientId,
          });
          const tokenEmail = ticket.getPayload()?.email;
          if (typeof tokenEmail === 'string' && tokenEmail.trim().length > 0) {
            email = tokenEmail.trim();
          }
        } catch {
          // Fallback to userinfo endpoint below when id_token verification fails
        }
      }

      if (!email) {
        const userInfoRes = await client.request<{ email?: string }>({
          url: 'https://www.googleapis.com/oauth2/v2/userinfo',
        });
        const infoEmail = userInfoRes.data?.email;
        if (typeof infoEmail === 'string' && infoEmail.trim().length > 0) {
          email = infoEmail.trim();
        }
      }

      if (!email) {
        throw new Error('Não foi possível obter o e-mail da conta Google.');
      }

      return {
        refreshToken:
          typeof tokens.refresh_token === 'string' ? tokens.refresh_token : '',
        email,
      };
    },

    async listCalendars(
      refreshToken: string,
    ): Promise<GoogleCalendarListItem[]> {
      const client = createOAuthClient(refreshToken);
      const cal = calendar({ version: 'v3', auth: client });
      const items: GoogleCalendarListItem[] = [];
      let pageToken: string | undefined;

      for (let page = 0; page < MAX_CALENDAR_LIST_PAGES; page++) {
        const res = await cal.calendarList.list({
          pageToken,
          maxResults: 100,
        });
        for (const entry of res.data.items ?? []) {
          if (!entry.id || entry.deleted) {
            continue;
          }
          items.push({
            id: entry.id,
            summary: entry.summary?.trim() || entry.id,
            primary: Boolean(entry.primary),
            accessRole: entry.accessRole ?? undefined,
          });
        }
        pageToken = res.data.nextPageToken ?? undefined;
        if (!pageToken) {
          break;
        }
      }

      return items;
    },

    async queryFreeBusy(
      refreshToken: string,
      input: { timeMin: string; timeMax: string; calendarIds: string[] },
    ): Promise<{ start: string; end: string }[]> {
      const uniqueIds = Array.from(
        new Set(input.calendarIds.map((id) => id.trim()).filter(Boolean)),
      );
      if (uniqueIds.length === 0) {
        return [];
      }

      const client = createOAuthClient(refreshToken);
      const cal = calendar({ version: 'v3', auth: client });
      const res = await cal.freebusy.query({
        requestBody: {
          timeMin: input.timeMin,
          timeMax: input.timeMax,
          items: uniqueIds.map((id) => ({ id })),
        },
      });

      const calendarsMap = res.data.calendars ?? {};
      const busy: { start: string; end: string }[] = [];
      let errorCount = 0;

      for (const id of uniqueIds) {
        const entry = calendarsMap[id];
        if (entry?.errors && entry.errors.length > 0) {
          errorCount += 1;
          continue;
        }
        for (const slot of entry?.busy ?? []) {
          if (
            typeof slot.start === 'string' &&
            typeof slot.end === 'string' &&
            Date.parse(slot.end) > Date.parse(slot.start)
          ) {
            busy.push({ start: slot.start, end: slot.end });
          }
        }
      }

      if (errorCount > 0) {
        throw new Error(
          `Falha ao consultar disponibilidade em ${errorCount} calendário(s) do Google.`,
        );
      }

      return busy;
    },

    async createEvent(
      refreshToken: string,
      calendarId: string,
      event: GoogleEventPayload,
    ): Promise<string> {
      const client = createOAuthClient(refreshToken);
      const cal = calendar({ version: 'v3', auth: client });
      const res = await cal.events.insert({
        calendarId,
        sendUpdates: 'none',
        requestBody: toGoogleEventRequestBody(event),
      });
      const eventId = res.data.id;
      if (!eventId) {
        throw new Error('Google Calendar não retornou o ID do evento criado.');
      }
      return eventId;
    },

    async updateEvent(
      refreshToken: string,
      calendarId: string,
      googleEventId: string,
      event: GoogleEventPayload,
    ): Promise<void> {
      const client = createOAuthClient(refreshToken);
      const cal = calendar({ version: 'v3', auth: client });
      await cal.events.patch({
        calendarId,
        eventId: googleEventId,
        sendUpdates: 'none',
        requestBody: toGoogleEventRequestBody(event),
      });
    },

    async deleteEvent(
      refreshToken: string,
      calendarId: string,
      googleEventId: string,
    ): Promise<void> {
      const client = createOAuthClient(refreshToken);
      const cal = calendar({ version: 'v3', auth: client });
      try {
        await cal.events.delete({
          calendarId,
          eventId: googleEventId,
          sendUpdates: 'none',
        });
      } catch (err: unknown) {
        const status = getHttpErrorStatus(err);
        if (status === 404 || status === 410) {
          return;
        }
        throw err;
      }
    },
  };
}
