import { describe, expect, it } from 'vitest';
import {
  budgetTierSchema,
  calendarDaySummarySchema,
  calendarMonthResponseSchema,
  canComplainantTransitionSacStatus,
  classifyCalendarDay,
  computeFreeIntervals,
  computeGoalProgress,
  coupleEventDtoSchema,
  coupleWindowSettingsSchema,
  createCoupleEventSchema,
  createGoalSchema,
  createGoalStepSchema,
  createIdeaSchema,
  createSacMessageSchema,
  createSacTicketSchema,
  createWidgetTokenSchema,
  dayAvailabilityKindSchema,
  formatMinutesToHhmm,
  geminiIdeaSuggestionSchema,
  generateIdeasSchema,
  goalCategorySchema,
  goalDtoSchema,
  goalStatusSchema,
  goalStepDtoSchema,
  googleCalendarListItemSchema,
  googleCalendarStatusDtoSchema,
  hhmmSchema,
  ideaCategorySchema,
  ideaDtoSchema,
  ideaSourceSchema,
  ideaStatusSchema,
  manualBusyDayInputSchema,
  parseHhmmToMinutes,
  randomizeIdeasSchema,
  requestSacAiReplySchema,
  sacCategorySchema,
  sacCategorySummarySchema,
  sacMessageDtoSchema,
  sacReplyToneSchema,
  sacSeveritySchema,
  sacStatusHistoryDtoSchema,
  sacStatusSchema,
  sacTicketDetailDtoSchema,
  sacTicketDtoSchema,
  sacTriageDraftSchema,
  sacTriageRequestSchema,
  sacTriageResponseSchema,
  sacTriageTurnSchema,
  timeIntervalSchema,
  updateCoupleEventSchema,
  updateGoalSchema,
  updateGoalStepSchema,
  updateGoogleCalendarPrefsSchema,
  updateIdeaSchema,
  updateSacStatusSchema,
  widgetSummaryDtoSchema,
  widgetTokenCreatedDtoSchema,
  widgetTokenDtoSchema,
} from './index.js';

describe('@nos/shared Phase 3 contracts', () => {
  describe('Ideas schemas', () => {
    it('exports expected idea enums', () => {
      expect(ideaCategorySchema.options).toEqual(['date', 'food', 'gift']);
      expect(budgetTierSchema.options).toEqual(['$', '$$', '$$$']);
      expect(ideaStatusSchema.options).toEqual(['pending', 'done']);
      expect(ideaSourceSchema.options).toEqual(['manual', 'gemini']);
    });

    it('rejects isSecret: true on date and food categories, accepts on gift', () => {
      expect(() =>
        createIdeaSchema.parse({
          category: 'date',
          title: 'Piquenique no parque',
          isSecret: true,
        }),
      ).toThrow();

      expect(() =>
        createIdeaSchema.parse({
          category: 'food',
          title: 'Lamen na Liberdade',
          isSecret: true,
        }),
      ).toThrow();

      const gift = createIdeaSchema.parse({
        category: 'gift',
        title: 'Perfume surpresa',
        isSecret: true,
        targetUsername: 'nathaly',
        tags: ['  aniversário ', 'cheiro', 'Aniversário', ''],
        url: 'https://example.com/perfume',
      });
      expect(gift.isSecret).toBe(true);
      expect(gift.targetUsername).toBe('nathaly');
      expect(gift.tags).toEqual(['aniversário', 'cheiro']);
      expect(gift.source).toBe('manual');
    });

    it('rejects unsafe URLs (javascript:, data:) and accepts http:/https: URLs', () => {
      expect(() =>
        createIdeaSchema.parse({
          category: 'food',
          title: 'Restaurante',
          url: 'javascript:alert(1)',
        }),
      ).toThrow();

      expect(() =>
        createIdeaSchema.parse({
          category: 'food',
          title: 'Restaurante',
          url: 'data:text/html,<script>alert(1)</script>',
        }),
      ).toThrow();

      expect(
        createIdeaSchema.parse({
          category: 'food',
          title: 'Restaurante',
          url: 'http://example.com/cardapio',
        }).url,
      ).toBe('http://example.com/cardapio');

      expect(() =>
        geminiIdeaSuggestionSchema.parse({
          title: 'Lugar suspeito',
          sources: [{ title: 'Bad', url: 'javascript:void(0)' }],
        }),
      ).toThrow();
    });

    it('enforces max 8 unique normalized tags', () => {
      expect(() =>
        createIdeaSchema.parse({
          category: 'date',
          title: 'Muitas tags',
          tags: ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9'],
        }),
      ).toThrow();

      expect(
        updateIdeaSchema.parse({
          tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'A'],
        }).tags,
      ).toHaveLength(8);
    });

    it('validates idea DTOs, randomizeIdeasSchema, generateIdeasSchema, and geminiIdeaSuggestionSchema', () => {
      const dto = ideaDtoSchema.parse({
        id: 'idea-1',
        ownerUserId: 'u1',
        ownerUsername: 'thiago',
        category: 'gift',
        title: 'Fone novo',
        notes: 'Cor preta',
        neighborhood: null,
        budgetTier: '$$$',
        tags: ['tech'],
        url: 'https://example.com/fone',
        isSecret: true,
        status: 'pending',
        targetUsername: 'nathaly',
        source: 'gemini',
        createdAt: '2026-12-28T12:00:00.000Z',
        updatedAt: '2026-12-28T12:00:00.000Z',
      });
      expect(dto.ownerUsername).toBe('thiago');
      expect(dto.targetUsername).toBe('nathaly');

      const rand = randomizeIdeasSchema.parse({});
      expect(rand.categories).toEqual(['date', 'food']);
      expect(rand.onlyPending).toBe(true);
      expect(() =>
        randomizeIdeasSchema.parse({ categories: ['gift'] }),
      ).toThrow();

      expect(
        generateIdeasSchema.parse({
          category: 'food',
          cuisine: 'japonesa',
          budgetTier: '$$',
        }).category,
      ).toBe('food');

      expect(
        geminiIdeaSuggestionSchema.parse({
          title: 'Restaurante Real',
          notes: 'Otimo lamen',
          neighborhood: 'Liberdade',
          budgetTier: '$$',
          tags: ['lamen'],
          url: 'https://example.com/ramen',
          sources: [{ title: 'Google Maps', url: 'https://maps.google.com/?q=ramen' }],
        }).sources,
      ).toHaveLength(1);
    });
  });

  describe('SAC schemas and transition rules', () => {
    it('exports expected SAC enums and enforces complainant status transition matrix', () => {
      expect(sacCategorySchema.options).toEqual([
        'atencao_carinho',
        'comunicacao',
        'pontualidade',
        'ciumes',
        'combinados',
        'outro',
      ]);
      expect(sacSeveritySchema.options).toEqual(['leve', 'moderado', 'grave', 'critico']);
      expect(sacStatusSchema.options).toEqual([
        'ABERTA',
        'RESPONDIDA',
        'RESOLVIDA',
        'AINDA_PRECISA_MELHORAR',
        'CANCELADA',
      ]);
      expect(sacReplyToneSchema.options).toEqual([
        'formal_meme',
        'carinhosa',
        'desculpas_pratico',
      ]);

      expect(canComplainantTransitionSacStatus('ABERTA', 'CANCELADA')).toBe(true);
      expect(canComplainantTransitionSacStatus('ABERTA', 'RESOLVIDA')).toBe(false);
      expect(canComplainantTransitionSacStatus('ABERTA', 'AINDA_PRECISA_MELHORAR')).toBe(false);

      expect(canComplainantTransitionSacStatus('RESPONDIDA', 'RESOLVIDA')).toBe(true);
      expect(canComplainantTransitionSacStatus('RESPONDIDA', 'AINDA_PRECISA_MELHORAR')).toBe(true);
      expect(canComplainantTransitionSacStatus('RESPONDIDA', 'CANCELADA')).toBe(true);

      expect(canComplainantTransitionSacStatus('AINDA_PRECISA_MELHORAR', 'RESOLVIDA')).toBe(true);
      expect(canComplainantTransitionSacStatus('AINDA_PRECISA_MELHORAR', 'CANCELADA')).toBe(true);
      expect(
        canComplainantTransitionSacStatus('AINDA_PRECISA_MELHORAR', 'AINDA_PRECISA_MELHORAR'),
      ).toBe(false);

      for (const target of ['RESOLVIDA', 'AINDA_PRECISA_MELHORAR', 'CANCELADA'] as const) {
        expect(canComplainantTransitionSacStatus('RESOLVIDA', target)).toBe(false);
        expect(canComplainantTransitionSacStatus('CANCELADA', target)).toBe(false);
      }
    });

    it('validates SAC triage, ticket, message, status, ai-reply, and summary schemas', () => {
      const turn = sacTriageTurnSchema.parse({ role: 'user', content: 'Atrasou 20 minutos' });
      expect(sacTriageRequestSchema.parse({ turns: [turn] }).turns).toHaveLength(1);

      const draft = sacTriageDraftSchema.parse({
        category: 'pontualidade',
        severity: 'leve',
        summary: 'Atraso no jantar',
        details: 'Chegou 20 minutos após o combinado.',
        expectedResolution: 'Avisar antes quando houver imprevisto.',
        incidentDate: '2026-12-27',
      });

      const triageResp = sacTriageResponseSchema.parse({
        reply: 'Protocolo em pré-análise pela Ouvidoria.',
        readyToConfirm: true,
        missingFields: [],
        draft,
      });
      expect(triageResp.readyToConfirm).toBe(true);

      expect(createSacTicketSchema.parse({ ...draft, rawTranscript: [turn] }).rawTranscript).toHaveLength(1);
      expect(createSacMessageSchema.parse({ body: 'Entendido, vou melhorar.' }).aiAssisted).toBe(false);
      expect(updateSacStatusSchema.parse({ toStatus: 'RESOLVIDA', note: 'Tudo certo' }).toStatus).toBe('RESOLVIDA');
      expect(requestSacAiReplySchema.parse({}).tone).toBe('formal_meme');

      const ticket = sacTicketDtoSchema.parse({
        id: 't1',
        protocolCode: 'SAC-2026-0001',
        complainantId: 'u1',
        complainantUsername: 'thiago',
        complainantDisplayName: 'Thiago',
        respondentId: 'u2',
        respondentUsername: 'nathaly',
        respondentDisplayName: 'Nathaly',
        category: 'pontualidade',
        severity: 'leve',
        summary: 'Atraso no jantar',
        details: 'Detalhes',
        expectedResolution: 'Avisar antes',
        incidentDate: '2026-12-27',
        status: 'ABERTA',
        createdAt: '2026-12-28T12:00:00.000Z',
        updatedAt: '2026-12-28T12:00:00.000Z',
      });
      const message = sacMessageDtoSchema.parse({
        id: 'm1',
        ticketId: 't1',
        senderId: 'u2',
        senderUsername: 'nathaly',
        senderDisplayName: 'Nathaly',
        body: 'Recebido com carinho.',
        aiAssisted: true,
        createdAt: '2026-12-28T12:05:00.000Z',
      });
      const history = sacStatusHistoryDtoSchema.parse({
        id: 'h1',
        ticketId: 't1',
        fromStatus: null,
        toStatus: 'ABERTA',
        changedByUserId: 'u1',
        changedByUsername: 'thiago',
        note: null,
        createdAt: '2026-12-28T12:00:00.000Z',
      });
      expect(
        sacTicketDetailDtoSchema.parse({ ticket, messages: [message], history: [history] })
          .messages,
      ).toHaveLength(1);

      expect(
        sacCategorySummarySchema.parse({
          category: 'pontualidade',
          total: 2,
          openCount: 1,
          resolvedCount: 1,
        }).total,
      ).toBe(2);
    });
  });

  describe('Calendar schemas and pure interval helpers', () => {
    it('parses and formats HH:MM strings and validates couple window settings', () => {
      expect(hhmmSchema.parse('09:30')).toBe('09:30');
      expect(() => hhmmSchema.parse('24:00')).toThrow();
      expect(() => hhmmSchema.parse('9:30')).toThrow();

      expect(parseHhmmToMinutes('00:00')).toBe(0);
      expect(parseHhmmToMinutes('18:30')).toBe(1110);
      expect(parseHhmmToMinutes('23:59')).toBe(1439);
      expect(() => parseHhmmToMinutes('25:00')).toThrow();

      expect(formatMinutesToHhmm(0)).toBe('00:00');
      expect(formatMinutesToHhmm(1110)).toBe('18:30');
      expect(formatMinutesToHhmm(1440)).toBe('24:00');

      expect(
        coupleWindowSettingsSchema.parse({
          weekdayFreeStart: '18:00',
          weekdayFreeEnd: '23:00',
          weekendFreeStart: '09:00',
          weekendFreeEnd: '23:00',
        }).weekdayFreeStart,
      ).toBe('18:00');

      expect(() =>
        coupleWindowSettingsSchema.parse({
          weekdayFreeStart: '23:00',
          weekdayFreeEnd: '18:00',
          weekendFreeStart: '09:00',
          weekendFreeEnd: '23:00',
        }),
      ).toThrow();
    });

    it('computes merged free intervals accurately', () => {
      expect(
        computeFreeIntervals(1080, 1380, [
          { startMin: 1140, endMin: 1200 },
          { startMin: 1170, endMin: 1230 },
          { startMin: 540, endMin: 1050 },
        ]),
      ).toEqual([
        { startMin: 1080, endMin: 1140 },
        { startMin: 1230, endMin: 1380 },
      ]);

      expect(computeFreeIntervals(1080, 1380, [{ startMin: 900, endMin: 1440 }])).toEqual([]);
      expect(computeFreeIntervals(1080, 1380, [])).toEqual([{ startMin: 1080, endMin: 1380 }]);
    });

    it('classifies calendar days into free_all_day, free_couple_window, couple_event, and busy', () => {
      expect(dayAvailabilityKindSchema.options).toEqual([
        'free_all_day',
        'free_couple_window',
        'couple_event',
        'busy',
      ]);

      expect(
        classifyCalendarDay({
          hasCoupleEvent: false,
          busyIntervals: [],
          coupleWindowStartMin: 1080,
          coupleWindowEndMin: 1380,
        }),
      ).toBe('free_all_day');

      expect(
        classifyCalendarDay({
          hasCoupleEvent: false,
          busyIntervals: [{ startMin: 540, endMin: 1050 }], // 09:00–17:30
          coupleWindowStartMin: 1080, // 18:00
          coupleWindowEndMin: 1380, // 23:00
        }),
      ).toBe('free_couple_window');

      expect(
        classifyCalendarDay({
          hasCoupleEvent: true,
          busyIntervals: [{ startMin: 1100, endMin: 1200 }],
          coupleWindowStartMin: 1080,
          coupleWindowEndMin: 1380,
        }),
      ).toBe('couple_event');

      expect(
        classifyCalendarDay({
          hasCoupleEvent: false,
          busyIntervals: [{ startMin: 1100, endMin: 1200 }],
          coupleWindowStartMin: 1080,
          coupleWindowEndMin: 1380,
        }),
      ).toBe('busy');
    });

    it('rejects endsAt <= startsAt on createCoupleEventSchema and updateCoupleEventSchema', () => {
      expect(() =>
        createCoupleEventSchema.parse({
          title: 'Jantar',
          startsAt: '2026-12-29T20:00:00.000Z',
          endsAt: '2026-12-29T20:00:00.000Z',
        }),
      ).toThrow();

      expect(() =>
        createCoupleEventSchema.parse({
          title: 'Jantar',
          startsAt: '2026-12-29T21:00:00.000Z',
          endsAt: '2026-12-29T20:00:00.000Z',
        }),
      ).toThrow();

      expect(() =>
        updateCoupleEventSchema.parse({
          startsAt: '2026-12-29T21:00:00.000Z',
          endsAt: '2026-12-29T20:00:00.000Z',
        }),
      ).toThrow();

      const event = coupleEventDtoSchema.parse({
        id: 'ev-1',
        title: 'Jantar',
        description: null,
        location: 'Paulista',
        startsAt: '2026-12-29T22:00:00.000Z',
        endsAt: '2026-12-29T23:30:00.000Z',
        allDay: false,
        linkedIdeaId: null,
        createdByUserId: 'u1',
        createdByUsername: 'thiago',
        googleSyncedThiago: true,
        googleSyncedNathaly: false,
        createdAt: '2026-12-28T12:00:00.000Z',
        updatedAt: '2026-12-28T12:00:00.000Z',
      });

      const interval = timeIntervalSchema.parse({ start: '18:00', end: '24:00' });
      const day = calendarDaySummarySchema.parse({
        date: '2026-12-29',
        kind: 'couple_event',
        freeWindows: [interval],
        events: [event],
        manualBusyBy: [],
      });

      expect(manualBusyDayInputSchema.parse({ note: 'Plantão' }).note).toBe('Plantão');
      expect(
        googleCalendarListItemSchema.parse({ id: 'primary', summary: 'Pessoal', primary: true })
          .primary,
      ).toBe(true);
      expect(
        updateGoogleCalendarPrefsSchema.parse({
          targetCalendarId: 'primary',
          freebusyCalendarIds: ['primary'],
        }).freebusyCalendarIds,
      ).toEqual(['primary']);
      expect(
        googleCalendarStatusDtoSchema.parse({
          configured: false,
          partners: [
            { username: 'thiago', connected: false, email: null },
            { username: 'nathaly', connected: false, email: null },
          ],
          targetCalendarId: null,
          freebusyCalendarIds: [],
          calendars: [],
          windows: {
            weekdayFreeStart: '18:00',
            weekdayFreeEnd: '23:00',
            weekendFreeStart: '09:00',
            weekendFreeEnd: '23:00',
          },
        }).configured,
      ).toBe(false);
      expect(
        calendarMonthResponseSchema.parse({
          month: '2026-12',
          timezone: 'America/Sao_Paulo',
          windows: {
            weekdayFreeStart: '18:00',
            weekdayFreeEnd: '23:00',
            weekendFreeStart: '09:00',
            weekendFreeEnd: '23:00',
          },
          days: [day],
          googleWarnings: [],
        }).days,
      ).toHaveLength(1);
    });
  });

  describe('Goals schemas and computeGoalProgress', () => {
    it('exports expected goal enums and computes progress accurately', () => {
      expect(goalCategorySchema.options).toEqual([
        'viagens',
        'financeiro',
        'experiencias',
        'casa',
        'saude',
        'outros',
      ]);
      expect(goalStatusSchema.options).toEqual(['EM_ANDAMENTO', 'CONCLUIDA', 'PAUSADA']);

      expect(
        computeGoalProgress([{ done: true }, { done: true }, { done: false }], 10, 'EM_ANDAMENTO'),
      ).toBe(67);
      expect(computeGoalProgress([], 45, 'EM_ANDAMENTO')).toBe(45);
      expect(computeGoalProgress([], 150, 'EM_ANDAMENTO')).toBe(100);
      expect(computeGoalProgress([], -10, 'EM_ANDAMENTO')).toBe(0);
      expect(computeGoalProgress([], null, 'CONCLUIDA')).toBe(100);
      expect(computeGoalProgress([], null, 'EM_ANDAMENTO')).toBe(0);
    });

    it('validates goal and step schemas', () => {
      const created = createGoalSchema.parse({
        title: 'Viagem para o Japão',
        category: 'viagens',
        steps: ['Passaportes', 'Passagens'],
      });
      expect(created.steps).toEqual(['Passaportes', 'Passagens']);
      expect(updateGoalSchema.parse({ status: 'CONCLUIDA' }).status).toBe('CONCLUIDA');
      expect(createGoalStepSchema.parse({ title: 'Reservar hotel' }).sortOrder).toBe(0);
      expect(updateGoalStepSchema.parse({ done: true }).done).toBe(true);

      const step = goalStepDtoSchema.parse({
        id: 's1',
        goalId: 'g1',
        title: 'Passaportes',
        done: true,
        sortOrder: 0,
      });
      expect(
        goalDtoSchema.parse({
          id: 'g1',
          title: 'Viagem para o Japão',
          description: null,
          category: 'viagens',
          targetDate: '2027-10-01',
          status: 'EM_ANDAMENTO',
          manualProgress: null,
          progress: 100,
          steps: [step],
          promotedTimelineItemId: null,
          completedAt: null,
          createdByUserId: 'u1',
          createdAt: '2026-12-28T12:00:00.000Z',
          updatedAt: '2026-12-28T12:00:00.000Z',
        }).progress,
      ).toBe(100);
    });
  });

  describe('Widget schemas', () => {
    it('validates widget token and strict widget summary schemas', () => {
      expect(createWidgetTokenSchema.parse({ label: 'iPhone Widget' }).label).toBe('iPhone Widget');
      const token = widgetTokenDtoSchema.parse({
        id: 'wt-1',
        label: 'iPhone Widget',
        lastUsedAt: null,
        createdAt: '2026-12-28T12:00:00.000Z',
      });
      expect(
        widgetTokenCreatedDtoSchema.parse({ token, rawToken: 'nosw_secret' }).rawToken,
      ).toBe('nosw_secret');

      const summary = widgetSummaryDtoSchema.parse({
        coupleSubtitle: 'Thiago & Nathaly',
        counters: [],
        latestMessage: {
          senderUsername: 'nathaly',
          senderDisplayName: 'Nathaly',
          preview: 'Boa noite!',
          createdAt: '2026-12-28T22:00:00.000Z',
        },
        nextEvent: {
          id: 'ev-1',
          title: 'Jantar',
          startsAt: '2026-12-29T22:00:00.000Z',
          endsAt: '2026-12-29T23:30:00.000Z',
          allDay: false,
          location: 'Paulista',
        },
        generatedAt: '2026-12-28T22:01:00.000Z',
      });
      expect(summary.coupleSubtitle).toBe('Thiago & Nathaly');

      expect(() =>
        widgetSummaryDtoSchema.parse({
          ...summary,
          secretGifts: [],
        }),
      ).toThrow();
    });
  });
});
