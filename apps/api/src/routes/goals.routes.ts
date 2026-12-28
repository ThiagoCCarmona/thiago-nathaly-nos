import {
  createGoalSchema,
  createGoalStepSchema,
  goalCategorySchema,
  goalStatusSchema,
  updateGoalSchema,
  updateGoalStepSchema,
} from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../plugins/auth.plugin.js';
import {
  GoalsConflictError,
  GoalsNotFoundError,
  GoalsValidationError,
  type GoalsService,
} from '../services/goals.service.js';

const listGoalsQuerySchema = z.object({
  status: goalStatusSchema.optional(),
  category: goalCategorySchema.optional(),
});

const promoteGoalTimelineSchema = z.object({
  isPublic: z.boolean().default(false),
});

export interface GoalsRoutesOptions {
  goalsService: GoalsService;
}

/**
 * Registers authenticated couple goals routes including checklist steps,
 * computed progress, and one-time promotion of completed goals to timeline.
 */
export async function goalsRoutes(
  app: FastifyInstance,
  opts: GoalsRoutesOptions,
): Promise<void> {
  app.get(
    '/api/goals',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsedQuery = listGoalsQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({ error: 'Filtros de metas inválidos' });
      }

      const goals = await opts.goalsService.listGoals(parsedQuery.data);
      return reply.code(200).send({ goals });
    },
  );

  app.post(
    '/api/goals',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = createGoalSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const goal = await opts.goalsService.createGoal(
        request.authUser.id,
        parsed.data,
      );
      return reply.code(201).send(goal);
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/goals/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = updateGoalSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const updated = await opts.goalsService.updateGoal(
        request.params.id,
        parsed.data,
      );
      if (!updated) {
        return reply.code(404).send({ error: 'Meta não encontrada' });
      }
      return reply.code(200).send(updated);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/goals/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const deleted = await opts.goalsService.deleteGoal(request.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Meta não encontrada' });
      }
      return reply.code(200).send({ ok: true });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/goals/:id/steps',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = createGoalStepSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const updated = await opts.goalsService.addStep(
        request.params.id,
        parsed.data,
      );
      if (!updated) {
        return reply.code(404).send({ error: 'Meta não encontrada' });
      }
      return reply.code(201).send(updated);
    },
  );

  app.patch<{ Params: { id: string; stepId: string } }>(
    '/api/goals/:id/steps/:stepId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = updateGoalStepSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const updated = await opts.goalsService.updateStep(
        request.params.id,
        request.params.stepId,
        parsed.data,
      );
      if (!updated) {
        return reply
          .code(404)
          .send({ error: 'Meta ou etapa não encontrada' });
      }
      return reply.code(200).send(updated);
    },
  );

  app.delete<{ Params: { id: string; stepId: string } }>(
    '/api/goals/:id/steps/:stepId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const updated = await opts.goalsService.deleteStep(
        request.params.id,
        request.params.stepId,
      );
      if (!updated) {
        return reply
          .code(404)
          .send({ error: 'Meta ou etapa não encontrada' });
      }
      return reply.code(200).send(updated);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/goals/:id/promote-timeline',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }

      const parsed = promoteGoalTimelineSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const result = await opts.goalsService.promoteToTimeline(
          request.params.id,
          request.authUser.id,
          { isPublic: parsed.data.isPublic },
        );
        return reply.code(201).send(result);
      } catch (err: unknown) {
        if (
          err instanceof GoalsValidationError ||
          err instanceof GoalsNotFoundError ||
          err instanceof GoalsConflictError
        ) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );
}
