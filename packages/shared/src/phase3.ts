import { z } from 'zod';
import { usernameSchema } from './auth.js';
import {
  accentColorSchema,
  counterDtoSchema,
  counterModeSchema,
  isoDateSchema,
} from './memories.js';

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MINUTES_PER_DAY = 1440;

/* -------------------------------------------------------------------------- */
/* URL & Time Helpers                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Validates that a string is an absolute URL using strictly `http:` or `https:`.
 * Rejects dangerous schemes such as `javascript:`, `data:`, and `vbscript:`.
 */
export function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(isSafeHttpUrl, 'URL deve usar protocolo http:// ou https://');

const isoDateTimeSchema = z
  .string()
  .datetime({ offset: true, message: 'Data/hora deve estar em formato ISO-8601 com fuso horário' });

const normalizedTagsSchema = z
  .array(z.string().trim().max(40))
  .transform((tags) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const tag of tags) {
      if (!tag) continue;
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(tag);
    }
    return out;
  })
  .refine((tags) => tags.length <= 8, {
    message: 'Máximo de 8 tags por ideia',
  });

/* -------------------------------------------------------------------------- */
/* Ideas Hub & Secret Gift Mode                                               */
/* -------------------------------------------------------------------------- */

export const ideaCategorySchema = z.enum(['date', 'food', 'gift']);
export type IdeaCategory = z.infer<typeof ideaCategorySchema>;

export const budgetTierSchema = z.enum(['$', '$$', '$$$']);
export type BudgetTier = z.infer<typeof budgetTierSchema>;

export const ideaStatusSchema = z.enum(['pending', 'done']);
export type IdeaStatus = z.infer<typeof ideaStatusSchema>;

export const ideaSourceSchema = z.enum(['manual', 'gemini']);
export type IdeaSource = z.infer<typeof ideaSourceSchema>;

export const createIdeaSchema = z
  .object({
    category: ideaCategorySchema,
    title: z.string().trim().min(1).max(120),
    notes: z.string().trim().max(2000).nullable().optional(),
    neighborhood: z.string().trim().max(100).nullable().optional(),
    budgetTier: budgetTierSchema.nullable().optional(),
    tags: normalizedTagsSchema.default([]),
    url: safeHttpUrlSchema.nullable().optional(),
    isSecret: z.boolean().default(false),
    targetUsername: usernameSchema.nullable().optional(),
    source: ideaSourceSchema.default('manual'),
  })
  .superRefine((data, ctx) => {
    if (data.isSecret && data.category !== 'gift') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isSecret'],
        message: 'Modo secreto só é permitido para ideias de presente',
      });
    }
  });
export type CreateIdeaInput = z.infer<typeof createIdeaSchema>;

export const updateIdeaSchema = z
  .object({
    category: ideaCategorySchema.optional(),
    title: z.string().trim().min(1).max(120).optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    neighborhood: z.string().trim().max(100).nullable().optional(),
    budgetTier: budgetTierSchema.nullable().optional(),
    tags: normalizedTagsSchema.optional(),
    url: safeHttpUrlSchema.nullable().optional(),
    isSecret: z.boolean().optional(),
    status: ideaStatusSchema.optional(),
    targetUsername: usernameSchema.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.isSecret === true && data.category !== undefined && data.category !== 'gift') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isSecret'],
        message: 'Modo secreto só é permitido para ideias de presente',
      });
    }
  });
export type UpdateIdeaInput = z.infer<typeof updateIdeaSchema>;

export const ideaDtoSchema = z.object({
  id: z.string().min(1),
  ownerUserId: z.string().min(1),
  ownerUsername: usernameSchema,
  category: ideaCategorySchema,
  title: z.string(),
  notes: z.string().nullable(),
  neighborhood: z.string().nullable(),
  budgetTier: budgetTierSchema.nullable(),
  tags: z.array(z.string()),
  url: safeHttpUrlSchema.nullable(),
  isSecret: z.boolean(),
  status: ideaStatusSchema,
  targetUsername: usernameSchema.nullable(),
  source: ideaSourceSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type IdeaDto = z.infer<typeof ideaDtoSchema>;

export const randomizeIdeasSchema = z.object({
  categories: z
    .array(z.enum(['date', 'food']))
    .min(1)
    .default(['date', 'food']),
  budgetTier: budgetTierSchema.optional(),
  onlyPending: z.boolean().default(true),
  excludeId: z.string().min(1).optional(),
});
export type RandomizeIdeasInput = z.infer<typeof randomizeIdeasSchema>;

export const generateIdeasSchema = z.object({
  category: ideaCategorySchema,
  cuisine: z.string().trim().max(80).optional(),
  mood: z.string().trim().max(80).optional(),
  occasion: z.string().trim().max(80).optional(),
  budgetTier: budgetTierSchema.optional(),
  setting: z.string().trim().max(80).optional(),
  style: z.string().trim().max(80).optional(),
  targetUsername: usernameSchema.optional(),
});
export type GenerateIdeasInput = z.infer<typeof generateIdeasSchema>;

export const groundingSourceSchema = z.object({
  title: z.string().trim().min(1).max(200),
  url: safeHttpUrlSchema,
});
export type GroundingSource = z.infer<typeof groundingSourceSchema>;

export const geminiIdeaSuggestionSchema = z.object({
  title: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(2000).nullable().default(null),
  neighborhood: z.string().trim().max(100).nullable().default(null),
  budgetTier: budgetTierSchema.nullable().default(null),
  tags: normalizedTagsSchema.default([]),
  url: safeHttpUrlSchema.nullable().default(null),
  mapsUrl: safeHttpUrlSchema.nullable().default(null),
  sources: z.array(groundingSourceSchema).default([]),
});
export type GeminiIdeaSuggestionDto = z.infer<typeof geminiIdeaSuggestionSchema>;

/* -------------------------------------------------------------------------- */
/* SAC do Casal                                                               */
/* -------------------------------------------------------------------------- */

export const sacCategorySchema = z.enum([
  'atencao_carinho',
  'comunicacao',
  'pontualidade',
  'ciumes',
  'combinados',
  'outro',
]);
export type SacCategory = z.infer<typeof sacCategorySchema>;

export const sacSeveritySchema = z.enum(['leve', 'moderado', 'grave', 'critico']);
export type SacSeverity = z.infer<typeof sacSeveritySchema>;

export const sacStatusSchema = z.enum([
  'ABERTA',
  'RESPONDIDA',
  'RESOLVIDA',
  'AINDA_PRECISA_MELHORAR',
  'CANCELADA',
]);
export type SacStatus = z.infer<typeof sacStatusSchema>;

export const sacComplainantTargetStatusSchema = z.enum([
  'RESOLVIDA',
  'AINDA_PRECISA_MELHORAR',
  'CANCELADA',
]);
export type SacComplainantTargetStatus = z.infer<typeof sacComplainantTargetStatusSchema>;

export const sacReplyToneSchema = z.enum([
  'formal_meme',
  'carinhosa',
  'desculpas_pratico',
]);
export type SacReplyTone = z.infer<typeof sacReplyToneSchema>;

const SAC_COMPLAINANT_TRANSITIONS: Record<
  SacStatus,
  readonly SacComplainantTargetStatus[]
> = {
  ABERTA: ['CANCELADA'],
  RESPONDIDA: ['RESOLVIDA', 'AINDA_PRECISA_MELHORAR', 'CANCELADA'],
  AINDA_PRECISA_MELHORAR: ['RESOLVIDA', 'CANCELADA'],
  RESOLVIDA: [],
  CANCELADA: [],
};

/**
 * Checks whether the complainant may transition a SAC ticket from `from` to `to`.
 * Terminal statuses (`RESOLVIDA`, `CANCELADA`) permit no further transitions.
 */
export function canComplainantTransitionSacStatus(
  from: SacStatus,
  to: SacComplainantTargetStatus,
): boolean {
  return SAC_COMPLAINANT_TRANSITIONS[from].includes(to);
}

export const sacTriageTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(2000),
});
export type SacTriageTurn = z.infer<typeof sacTriageTurnSchema>;

export const sacTriageRequestSchema = z.object({
  turns: z.array(sacTriageTurnSchema).min(1).max(24),
});
export type SacTriageRequest = z.infer<typeof sacTriageRequestSchema>;

export const sacTriageDraftSchema = z.object({
  category: sacCategorySchema,
  severity: sacSeveritySchema,
  summary: z.string().trim().min(1).max(160),
  details: z.string().trim().min(1).max(4000),
  expectedResolution: z.string().trim().min(1).max(1000),
  incidentDate: isoDateSchema.nullable().optional(),
});
export type SacTriageDraft = z.infer<typeof sacTriageDraftSchema>;

export const sacTriageResponseSchema = z.object({
  reply: z.string().trim().min(1).max(2000),
  readyToConfirm: z.boolean(),
  missingFields: z.array(z.string().trim().min(1)).default([]),
  draft: sacTriageDraftSchema.nullable().default(null),
});
export type SacTriageResponseDto = z.infer<typeof sacTriageResponseSchema>;

export const createSacTicketSchema = sacTriageDraftSchema.extend({
  rawTranscript: z.array(sacTriageTurnSchema).max(40).default([]),
});
export type CreateSacTicketInput = z.infer<typeof createSacTicketSchema>;

export const createSacMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  aiAssisted: z.boolean().default(false),
});
export type CreateSacMessageInput = z.infer<typeof createSacMessageSchema>;

export const updateSacStatusSchema = z.object({
  toStatus: sacComplainantTargetStatusSchema,
  note: z.string().trim().max(1000).nullable().optional(),
});
export type UpdateSacStatusInput = z.infer<typeof updateSacStatusSchema>;

export const requestSacAiReplySchema = z.object({
  tone: sacReplyToneSchema.default('formal_meme'),
});
export type RequestSacAiReplyInput = z.infer<typeof requestSacAiReplySchema>;

export const sacTicketDtoSchema = z.object({
  id: z.string().min(1),
  protocolCode: z.string().min(1),
  complainantId: z.string().min(1),
  complainantUsername: usernameSchema,
  complainantDisplayName: z.string().min(1),
  respondentId: z.string().min(1),
  respondentUsername: usernameSchema,
  respondentDisplayName: z.string().min(1),
  category: sacCategorySchema,
  severity: sacSeveritySchema,
  summary: z.string(),
  details: z.string(),
  expectedResolution: z.string(),
  incidentDate: isoDateSchema.nullable(),
  status: sacStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SacTicketDto = z.infer<typeof sacTicketDtoSchema>;

export const sacMessageDtoSchema = z.object({
  id: z.string().min(1),
  ticketId: z.string().min(1),
  senderId: z.string().min(1),
  senderUsername: usernameSchema,
  senderDisplayName: z.string().min(1),
  body: z.string(),
  aiAssisted: z.boolean(),
  createdAt: z.string(),
});
export type SacMessageDto = z.infer<typeof sacMessageDtoSchema>;

export const sacStatusHistoryDtoSchema = z.object({
  id: z.string().min(1),
  ticketId: z.string().min(1),
  fromStatus: sacStatusSchema.nullable(),
  toStatus: sacStatusSchema,
  changedByUserId: z.string().min(1),
  changedByUsername: usernameSchema,
  note: z.string().nullable(),
  createdAt: z.string(),
});
export type SacStatusHistoryDto = z.infer<typeof sacStatusHistoryDtoSchema>;

export const sacTicketDetailDtoSchema = z.object({
  ticket: sacTicketDtoSchema,
  messages: z.array(sacMessageDtoSchema),
  history: z.array(sacStatusHistoryDtoSchema),
});
export type SacTicketDetailDto = z.infer<typeof sacTicketDetailDtoSchema>;

export const sacCategorySummarySchema = z.object({
  category: sacCategorySchema,
  total: z.number().int().nonnegative(),
  openCount: z.number().int().nonnegative(),
  resolvedCount: z.number().int().nonnegative(),
});
export type SacCategorySummary = z.infer<typeof sacCategorySummarySchema>;

/* -------------------------------------------------------------------------- */
/* Couple Calendar & Google Calendar Integration                              */
/* -------------------------------------------------------------------------- */

export interface MinuteInterval {
  startMin: number;
  endMin: number;
}

export const hhmmSchema = z
  .string()
  .regex(HHMM_RE, 'Horário deve estar no formato HH:MM');

/**
 * Parses a strict `HH:MM` (00:00..23:59) string into minutes since midnight.
 */
export function parseHhmmToMinutes(hhmm: string): number {
  const match = HHMM_RE.exec(hhmm);
  if (!match) {
    throw new Error(`Invalid HH:MM time "${hhmm}": expected 00:00..23:59`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Formats minutes since midnight into `HH:MM` (or `'24:00'` for end-of-day 1440).
 */
export function formatMinutesToHhmm(minutes: number): string {
  if (!Number.isFinite(minutes)) {
    throw new Error(`Invalid minutes value: ${minutes}`);
  }
  const clamped = Math.max(0, Math.min(MINUTES_PER_DAY, Math.round(minutes)));
  if (clamped === MINUTES_PER_DAY) {
    return '24:00';
  }
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export const coupleWindowSettingsSchema = z
  .object({
    weekdayFreeStart: hhmmSchema,
    weekdayFreeEnd: hhmmSchema,
    weekendFreeStart: hhmmSchema,
    weekendFreeEnd: hhmmSchema,
  })
  .superRefine((data, ctx) => {
    if (parseHhmmToMinutes(data.weekdayFreeEnd) <= parseHhmmToMinutes(data.weekdayFreeStart)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['weekdayFreeEnd'],
        message: 'Horário final de dias úteis deve ser posterior ao inicial',
      });
    }
    if (parseHhmmToMinutes(data.weekendFreeEnd) <= parseHhmmToMinutes(data.weekendFreeStart)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['weekendFreeEnd'],
        message: 'Horário final de fins de semana deve ser posterior ao inicial',
      });
    }
  });
export type CoupleWindowSettings = z.infer<typeof coupleWindowSettingsSchema>;

export const dayAvailabilityKindSchema = z.enum([
  'free_all_day',
  'free_couple_window',
  'couple_event',
  'busy',
]);
export type DayAvailabilityKind = z.infer<typeof dayAvailabilityKindSchema>;

export const timeIntervalSchema = z.object({
  start: hhmmSchema,
  end: z.union([hhmmSchema, z.literal('24:00')]),
});
export type TimeInterval = z.infer<typeof timeIntervalSchema>;

/**
 * Normalizes, clamps, and merges busy intervals within `[dayStartMin, dayEndMin)`
 * and returns the sorted non-empty free gaps.
 */
export function computeFreeIntervals(
  dayStartMin: number,
  dayEndMin: number,
  busyIntervals: readonly MinuteInterval[],
): MinuteInterval[] {
  if (dayEndMin <= dayStartMin) {
    return [];
  }

  const clamped = busyIntervals
    .map((interval) => ({
      startMin: Math.max(dayStartMin, interval.startMin),
      endMin: Math.min(dayEndMin, interval.endMin),
    }))
    .filter((interval) => interval.endMin > interval.startMin)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  if (clamped.length === 0) {
    return [{ startMin: dayStartMin, endMin: dayEndMin }];
  }

  const merged: MinuteInterval[] = [];
  for (const curr of clamped) {
    const prev = merged[merged.length - 1];
    if (prev && curr.startMin <= prev.endMin) {
      prev.endMin = Math.max(prev.endMin, curr.endMin);
    } else {
      merged.push({ startMin: curr.startMin, endMin: curr.endMin });
    }
  }

  const free: MinuteInterval[] = [];
  let cursor = dayStartMin;
  for (const busy of merged) {
    if (busy.startMin > cursor) {
      free.push({ startMin: cursor, endMin: busy.startMin });
    }
    cursor = Math.max(cursor, busy.endMin);
  }
  if (dayEndMin > cursor) {
    free.push({ startMin: cursor, endMin: dayEndMin });
  }

  return free;
}

function hasOverlap(
  busyIntervals: readonly MinuteInterval[],
  windowStartMin: number,
  windowEndMin: number,
): boolean {
  if (windowEndMin <= windowStartMin) {
    return false;
  }
  return busyIntervals.some(
    (interval) =>
      interval.endMin > interval.startMin &&
      interval.endMin > windowStartMin &&
      interval.startMin < windowEndMin,
  );
}

/**
 * Classifies a calendar day for the couple calendar:
 * - `'couple_event'` when there is at least one couple event on the date
 * - `'free_all_day'` when no busy interval overlaps `[0, 1440)`
 * - `'free_couple_window'` when the configured couple window has zero overlap with busy intervals
 * - `'busy'` otherwise
 */
export function classifyCalendarDay(input: {
  hasCoupleEvent: boolean;
  busyIntervals: readonly MinuteInterval[];
  coupleWindowStartMin: number;
  coupleWindowEndMin: number;
}): DayAvailabilityKind {
  if (input.hasCoupleEvent) {
    return 'couple_event';
  }
  if (!hasOverlap(input.busyIntervals, 0, MINUTES_PER_DAY)) {
    return 'free_all_day';
  }
  if (
    !hasOverlap(
      input.busyIntervals,
      input.coupleWindowStartMin,
      input.coupleWindowEndMin,
    )
  ) {
    return 'free_couple_window';
  }
  return 'busy';
}

export const coupleEventDtoSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  startsAt: z.string(),
  endsAt: z.string(),
  allDay: z.boolean(),
  linkedIdeaId: z.string().nullable(),
  createdByUserId: z.string().min(1),
  createdByUsername: usernameSchema,
  googleSyncedThiago: z.boolean(),
  googleSyncedNathaly: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CoupleEventDto = z.infer<typeof coupleEventDtoSchema>;

export const createCoupleEventSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    allDay: z.boolean().default(false),
    linkedIdeaId: z.string().min(1).nullable().optional(),
  })
  .refine((data) => Date.parse(data.endsAt) > Date.parse(data.startsAt), {
    message: 'Horário de término deve ser posterior ao início',
    path: ['endsAt'],
  });
export type CreateCoupleEventInput = z.infer<typeof createCoupleEventSchema>;

export const updateCoupleEventSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    startsAt: isoDateTimeSchema.optional(),
    endsAt: isoDateTimeSchema.optional(),
    allDay: z.boolean().optional(),
    linkedIdeaId: z.string().min(1).nullable().optional(),
  })
  .refine(
    (data) => {
      if (data.startsAt === undefined || data.endsAt === undefined) {
        return true;
      }
      return Date.parse(data.endsAt) > Date.parse(data.startsAt);
    },
    {
      message: 'Horário de término deve ser posterior ao início',
      path: ['endsAt'],
    },
  );
export type UpdateCoupleEventInput = z.infer<typeof updateCoupleEventSchema>;

export const googleCalendarEventDtoSchema = z.object({
  id: z.string().min(1),
  ownerUsername: usernameSchema,
  title: z.string().min(1),
  startsAt: z.string(),
  endsAt: z.string(),
  allDay: z.boolean(),
  location: z.string().nullable(),
  hiddenTitle: z.boolean().default(false),
});
export type GoogleCalendarEventDto = z.infer<typeof googleCalendarEventDtoSchema>;

export const calendarCounterMarkerSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  mode: counterModeSchema,
  referenceDate: isoDateSchema,
  accentColor: accentColorSchema,
  isAnniversary: z.boolean(),
  anniversaryYears: z.number().int().nonnegative().nullable(),
});
export type CalendarCounterMarker = z.infer<typeof calendarCounterMarkerSchema>;

export const calendarHolidayDtoSchema = z.object({
  name: z.string().min(1),
  source: z.enum(['brazil', 'google']),
});
export type CalendarHolidayDto = z.infer<typeof calendarHolidayDtoSchema>;

export const calendarDaySummarySchema = z.object({
  date: isoDateSchema,
  kind: dayAvailabilityKindSchema,
  freeWindows: z.array(timeIntervalSchema),
  events: z.array(coupleEventDtoSchema),
  googleEvents: z.array(googleCalendarEventDtoSchema).default([]),
  counters: z.array(calendarCounterMarkerSchema).default([]),
  holidays: z.array(calendarHolidayDtoSchema).default([]),
  manualBusyBy: z.array(usernameSchema),
});
export type CalendarDaySummary = z.infer<typeof calendarDaySummarySchema>;

export const manualBusyDayInputSchema = z.object({
  note: z.string().trim().max(200).nullable().optional(),
});
export type ManualBusyDayInput = z.infer<typeof manualBusyDayInputSchema>;

export const googleCalendarListItemSchema = z.object({
  id: z.string().min(1),
  summary: z.string(),
  primary: z.boolean().default(false),
  accessRole: z.string().optional(),
});
export type GoogleCalendarListItem = z.infer<typeof googleCalendarListItemSchema>;

export const updateGoogleCalendarPrefsSchema = z.object({
  targetCalendarId: z.string().trim().min(1).max(255),
  freebusyCalendarIds: z.array(z.string().trim().min(1).max(255)).max(20),
  shareEventTitles: z.boolean().optional(),
});
export type UpdateGoogleCalendarPrefsInput = z.infer<typeof updateGoogleCalendarPrefsSchema>;

export const googleCalendarPartnerStatusSchema = z.object({
  username: usernameSchema,
  connected: z.boolean(),
  email: z.string().nullable(),
});
export type GoogleCalendarPartnerStatus = z.infer<typeof googleCalendarPartnerStatusSchema>;

export const googleCalendarStatusDtoSchema = z.object({
  configured: z.boolean(),
  partners: z.array(googleCalendarPartnerStatusSchema),
  targetCalendarId: z.string().nullable(),
  freebusyCalendarIds: z.array(z.string()),
  shareEventTitles: z.boolean().default(true),
  calendars: z.array(googleCalendarListItemSchema),
  calendarsError: z.boolean().default(false),
  windows: coupleWindowSettingsSchema,
});
export type GoogleCalendarStatusDto = z.infer<typeof googleCalendarStatusDtoSchema>;

export const calendarMonthResponseSchema = z.object({
  month: z.string().regex(YEAR_MONTH_RE, 'Mês deve estar no formato YYYY-MM'),
  timezone: z.string().min(1),
  windows: coupleWindowSettingsSchema,
  days: z.array(calendarDaySummarySchema),
  googleWarnings: z.array(z.string()),
});
export type CalendarMonthResponseDto = z.infer<typeof calendarMonthResponseSchema>;

/* -------------------------------------------------------------------------- */
/* Couple Goals                                                               */
/* -------------------------------------------------------------------------- */

export const goalCategorySchema = z.enum([
  'viagens',
  'financeiro',
  'experiencias',
  'casa',
  'saude',
  'outros',
]);
export type GoalCategory = z.infer<typeof goalCategorySchema>;

export const goalStatusSchema = z.enum(['EM_ANDAMENTO', 'CONCLUIDA', 'PAUSADA']);
export type GoalStatus = z.infer<typeof goalStatusSchema>;

export const createGoalSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).nullable().optional(),
  category: goalCategorySchema.default('outros'),
  targetDate: isoDateSchema.nullable().optional(),
  manualProgress: z.number().int().min(0).max(100).nullable().optional(),
  steps: z.array(z.string().trim().min(1).max(160)).max(50).default([]),
});
export type CreateGoalInput = z.infer<typeof createGoalSchema>;

export const updateGoalSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  category: goalCategorySchema.optional(),
  targetDate: isoDateSchema.nullable().optional(),
  status: goalStatusSchema.optional(),
  manualProgress: z.number().int().min(0).max(100).nullable().optional(),
});
export type UpdateGoalInput = z.infer<typeof updateGoalSchema>;

export const createGoalStepSchema = z.object({
  title: z.string().trim().min(1).max(160),
  sortOrder: z.number().int().min(0).default(0),
});
export type CreateGoalStepInput = z.infer<typeof createGoalStepSchema>;

export const updateGoalStepSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  done: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});
export type UpdateGoalStepInput = z.infer<typeof updateGoalStepSchema>;

export const goalStepDtoSchema = z.object({
  id: z.string().min(1),
  goalId: z.string().min(1),
  title: z.string(),
  done: z.boolean(),
  sortOrder: z.number().int().nonnegative(),
});
export type GoalStepDto = z.infer<typeof goalStepDtoSchema>;

export const goalDtoSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  description: z.string().nullable(),
  category: goalCategorySchema,
  targetDate: isoDateSchema.nullable(),
  status: goalStatusSchema,
  manualProgress: z.number().int().min(0).max(100).nullable(),
  progress: z.number().int().min(0).max(100),
  steps: z.array(goalStepDtoSchema),
  promotedTimelineItemId: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdByUserId: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type GoalDto = z.infer<typeof goalDtoSchema>;

/**
 * Computes clamped integer progress (0..100) for a couple goal:
 * checklist percentage when steps exist; else `manualProgress` when provided;
 * else `100` for `CONCLUIDA` or `0` otherwise.
 */
export function computeGoalProgress(
  steps: readonly { done: boolean }[],
  manualProgress: number | null,
  status: GoalStatus,
): number {
  if (steps.length > 0) {
    const doneCount = steps.filter((step) => step.done).length;
    return Math.max(0, Math.min(100, Math.round((doneCount / steps.length) * 100)));
  }
  if (manualProgress !== null) {
    return Math.max(0, Math.min(100, Math.round(manualProgress)));
  }
  return status === 'CONCLUIDA' ? 100 : 0;
}

/* -------------------------------------------------------------------------- */
/* Widget Tokens & Summary                                                    */
/* -------------------------------------------------------------------------- */

export const createWidgetTokenSchema = z.object({
  label: z.string().trim().min(1).max(80),
});
export type CreateWidgetTokenInput = z.infer<typeof createWidgetTokenSchema>;

export const widgetTokenDtoSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type WidgetTokenDto = z.infer<typeof widgetTokenDtoSchema>;

export const widgetTokenCreatedDtoSchema = z.object({
  token: widgetTokenDtoSchema,
  rawToken: z.string().min(1),
});
export type WidgetTokenCreatedDto = z.infer<typeof widgetTokenCreatedDtoSchema>;

export const widgetSummaryDtoSchema = z
  .object({
    coupleSubtitle: z.string().nullable(),
    counters: z.array(counterDtoSchema),
    latestMessage: z
      .object({
        senderUsername: usernameSchema,
        senderDisplayName: z.string(),
        preview: z.string(),
        createdAt: z.string(),
      })
      .nullable(),
    nextEvent: z
      .object({
        id: z.string().min(1),
        title: z.string(),
        startsAt: z.string(),
        endsAt: z.string(),
        allDay: z.boolean(),
        location: z.string().nullable(),
      })
      .nullable(),
    generatedAt: z.string(),
  })
  .strict();
export type WidgetSummaryDto = z.infer<typeof widgetSummaryDtoSchema>;
