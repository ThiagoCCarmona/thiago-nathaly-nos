import {
  coupleWindowSettingsSchema,
  createCoupleEventSchema,
  manualBusyDayInputSchema,
  updateCoupleEventSchema,
  updateGoogleCalendarPrefsSchema,
} from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../plugins/auth.plugin.js';
import {
  CalendarConfigError,
  CalendarNotFoundError,
  CalendarStateError,
  CalendarValidationError,
  type CalendarService,
} from '../services/calendar.service.js';
import { isUuid } from '../services/media.service.js';

const callbackQuerySchema = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
});

const monthQuerySchema = z.object({
  month: z.string().min(1),
  tz: z.string().optional(),
  refresh: z.enum(['0', '1']).optional(),
});

export interface CalendarRoutesOptions {
  calendarService: CalendarService;
}

/**
 * Registers Couple Calendar routes: Google OAuth2 connect/callback/disconnect/status,
 * calendar preferences, couple free windows, monthly availability view, manual busy
 * day toggles, and dual-synced couple event CRUD.
 */
export async function calendarRoutes(
  app: FastifyInstance,
  opts: CalendarRoutesOptions,
): Promise<void> {
  app.get(
    '/api/calendar/google/auth-url',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      try {
        const result = opts.calendarService.createGoogleAuthUrl(
          request.authUser.id,
        );
        return reply.code(200).send(result);
      } catch (err: unknown) {
        if (err instanceof CalendarConfigError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.get(
    '/api/calendar/google/callback',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = callbackQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Parâmetros de callback OAuth inválidos' });
      }

      try {
        const redirectLocation =
          await opts.calendarService.handleGoogleOAuthCallback({
            userId: request.authUser.id,
            state: parsed.data.state,
            code: parsed.data.code,
            error: parsed.data.error,
          });
        return reply.redirect(redirectLocation, 302);
      } catch (err: unknown) {
        if (err instanceof CalendarStateError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.delete(
    '/api/calendar/google',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const result = await opts.calendarService.disconnectGoogle(
        request.authUser.id,
      );
      return reply.code(200).send(result);
    },
  );

  app.get(
    '/api/calendar/google/status',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const status = await opts.calendarService.getGoogleStatus(
        request.authUser.id,
      );
      return reply.code(200).send(status);
    },
  );

  app.patch(
    '/api/calendar/google/preferences',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = updateGoogleCalendarPrefsSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const status = await opts.calendarService.updateGooglePreferences(
          request.authUser.id,
          parsed.data,
        );
        return reply.code(200).send(status);
      } catch (err: unknown) {
        if (err instanceof CalendarNotFoundError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.patch(
    '/api/calendar/windows',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = coupleWindowSettingsSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }
      const updated = await opts.calendarService.updateWindows(parsed.data);
      return reply.code(200).send(updated);
    },
  );

  app.get(
    '/api/calendar/month',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = monthQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Mês inválido. Use YYYY-MM' });
      }

      try {
        const month = await opts.calendarService.getMonthCalendar({
          month: parsed.data.month,
          tz: parsed.data.tz,
          refresh: parsed.data.refresh === '1',
          viewerUsername: request.authUser.username,
        });
        return reply.code(200).send(month);
      } catch (err: unknown) {
        if (err instanceof CalendarValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.put<{ Params: { date: string } }>(
    '/api/calendar/manual-busy/:date',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = manualBusyDayInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const result = await opts.calendarService.setManualBusyDay(
          request.authUser.id,
          request.params.date,
          parsed.data.note ?? null,
        );
        return reply.code(200).send(result);
      } catch (err: unknown) {
        if (err instanceof CalendarValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.delete<{ Params: { date: string } }>(
    '/api/calendar/manual-busy/:date',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      try {
        const result = await opts.calendarService.clearManualBusyDay(
          request.authUser.id,
          request.params.date,
        );
        return reply.code(200).send(result);
      } catch (err: unknown) {
        if (err instanceof CalendarValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.post(
    '/api/calendar/events',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = createCoupleEventSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const result = await opts.calendarService.createEvent(
          request.authUser,
          parsed.data,
        );
        return reply.code(201).send(result);
      } catch (err: unknown) {
        if (err instanceof CalendarValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/calendar/events/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Evento não encontrado' });
      }
      const parsed = updateCoupleEventSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const result = await opts.calendarService.updateEvent(
          request.params.id,
          request.authUser,
          parsed.data,
        );
        return reply.code(200).send(result);
      } catch (err: unknown) {
        if (
          err instanceof CalendarValidationError ||
          err instanceof CalendarNotFoundError
        ) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/calendar/events/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Evento não encontrado' });
      }

      try {
        const result = await opts.calendarService.deleteEvent(
          request.params.id,
          request.authUser,
        );
        return reply.code(200).send(result);
      } catch (err: unknown) {
        if (err instanceof CalendarNotFoundError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );
}
