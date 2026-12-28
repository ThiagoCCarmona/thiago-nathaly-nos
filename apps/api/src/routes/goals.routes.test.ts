import {
  goalDtoSchema,
  timelineItemDtoSchema,
  type GoalDto,
  type TimelineItemDto,
} from '@nos/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { createGoalsService, createPgGoalsRepository } from '../services/goals.service.js';
import type { AppDatabase } from '../db/client.js';
import { goals, timelineItems } from '../db/schema.js';
import { createInMemoryGoalsRepository } from '../services/goals.test-helpers.js';
import { createInMemoryMediaRepository } from '../services/media.test-helpers.js';
import { createTimelineService } from '../services/timeline.service.js';
import { createInMemoryTimelineRepository } from '../services/timeline.test-helpers.js';

function cookiePair(setCookieHeader: string | string[] | undefined): string {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const found = headers.find((header) =>
    header.startsWith(`${SESSION_COOKIE_NAME}=`),
  );
  if (!found) {
    throw new Error(`Missing ${SESSION_COOKIE_NAME} Set-Cookie header`);
  }
  return found.split(';')[0] ?? found;
}

async function setupGoalsApp() {
  let currentNow = new Date('2026-12-20T15:30:00.000Z');
  const now = () => new Date(currentNow.getTime());
  const setNow = (iso: string) => {
    currentNow = new Date(iso);
  };

  const env = loadEnv({ NODE_ENV: 'test' });
  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  const mediaRepo = createInMemoryMediaRepository();
  const timelineRepo = createInMemoryTimelineRepository({
    getUsers: () => authRepo.getUsers(),
    mediaRepo,
    now,
  });
  const timelineService = createTimelineService(timelineRepo, mediaRepo);

  const goalsRepo = createInMemoryGoalsRepository({
    timelineService,
    now,
  });
  const goalsService = createGoalsService(goalsRepo, { now });

  const app = buildApp({
    env,
    authService,
    timelineService,
    goalsService,
    checkDb: async () => true,
    logger: false,
  });

  const login = async (username: 'thiago' | 'nathaly', password: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password },
    });
    expect(res.statusCode).toBe(200);
    return cookiePair(res.headers['set-cookie']);
  };

  return {
    app,
    timelineService,
    login,
    setNow,
  };
}

describe('goalsRoutes', () => {
  it('returns 401 on all /api/goals endpoints when unauthenticated', async () => {
    const { app } = await setupGoalsApp();
    const fakeId = '00000000-0000-4000-8000-000000000001';
    const fakeStepId = '00000000-0000-4000-8000-000000000002';

    const requests = [
      { method: 'GET' as const, url: '/api/goals' },
      {
        method: 'POST' as const,
        url: '/api/goals',
        payload: { title: 'Viajar para Gramado' },
      },
      {
        method: 'PATCH' as const,
        url: `/api/goals/${fakeId}`,
        payload: { title: 'Atualizada' },
      },
      { method: 'DELETE' as const, url: `/api/goals/${fakeId}` },
      {
        method: 'POST' as const,
        url: `/api/goals/${fakeId}/steps`,
        payload: { title: 'Passo 1' },
      },
      {
        method: 'PATCH' as const,
        url: `/api/goals/${fakeId}/steps/${fakeStepId}`,
        payload: { done: true },
      },
      {
        method: 'DELETE' as const,
        url: `/api/goals/${fakeId}/steps/${fakeStepId}`,
      },
      {
        method: 'POST' as const,
        url: `/api/goals/${fakeId}/promote-timeline`,
      },
    ];

    for (const req of requests) {
      const res = await app.inject(req);
      expect(res.statusCode, `${req.method} ${req.url}`).toBe(401);
    }

    await app.close();
  });

  it('creates goal with steps, updates checklist progress (0 -> 50 -> 100), filters, and manages steps & deletion', async () => {
    const { app, login } = await setupGoalsApp();
    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/goals',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Viagem para Gramado',
        description: 'Frio, fondue e vinho.',
        category: 'viagens',
        targetDate: '2027-07-15',
        steps: ['Reservar voo', 'Reservar hotel'],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = goalDtoSchema.parse(createRes.json());
    expect(created.status).toBe('EM_ANDAMENTO');
    expect(created.progress).toBe(0);
    expect(created.completedAt).toBeNull();
    expect(created.promotedTimelineItemId).toBeNull();
    expect(created.steps.map((s) => s.title)).toEqual([
      'Reservar voo',
      'Reservar hotel',
    ]);
    expect(created.steps.map((s) => s.sortOrder)).toEqual([0, 1]);

    // Toggle first step done -> 50%
    const step1 = created.steps[0]!;
    const toggle1Res = await app.inject({
      method: 'PATCH',
      url: `/api/goals/${created.id}/steps/${step1.id}`,
      headers: { cookie: nathalyCookie },
      payload: { done: true },
    });
    expect(toggle1Res.statusCode).toBe(200);
    const afterStep1 = goalDtoSchema.parse(toggle1Res.json());
    expect(afterStep1.progress).toBe(50);

    // Toggle second step done -> 100%
    const step2 = created.steps[1]!;
    const toggle2Res = await app.inject({
      method: 'PATCH',
      url: `/api/goals/${created.id}/steps/${step2.id}`,
      headers: { cookie: thiagoCookie },
      payload: { done: true },
    });
    expect(toggle2Res.statusCode).toBe(200);
    const afterStep2 = goalDtoSchema.parse(toggle2Res.json());
    expect(afterStep2.progress).toBe(100);

    // Add a new step -> 2/3 done -> 67%
    const addStepRes = await app.inject({
      method: 'POST',
      url: `/api/goals/${created.id}/steps`,
      headers: { cookie: nathalyCookie },
      payload: { title: 'Montar roteiro de fondues', sortOrder: 2 },
    });
    expect(addStepRes.statusCode).toBe(201);
    const afterAddStep = goalDtoSchema.parse(addStepRes.json());
    expect(afterAddStep.steps).toHaveLength(3);
    expect(afterAddStep.progress).toBe(67);
    const addedStep = afterAddStep.steps[2]!;
    expect(addedStep.title).toBe('Montar roteiro de fondues');

    // Rename & reorder step
    const renameStepRes = await app.inject({
      method: 'PATCH',
      url: `/api/goals/${created.id}/steps/${addedStep.id}`,
      headers: { cookie: thiagoCookie },
      payload: { title: 'Roteiro de restaurantes', sortOrder: 5 },
    });
    expect(renameStepRes.statusCode).toBe(200);
    const renamed = goalDtoSchema.parse(renameStepRes.json());
    expect(renamed.steps[2]?.title).toBe('Roteiro de restaurantes');
    expect(renamed.steps[2]?.sortOrder).toBe(5);

    // Delete added step -> back to 100%
    const delStepRes = await app.inject({
      method: 'DELETE',
      url: `/api/goals/${created.id}/steps/${addedStep.id}`,
      headers: { cookie: nathalyCookie },
    });
    expect(delStepRes.statusCode).toBe(200);
    const afterDelStep = goalDtoSchema.parse(delStepRes.json());
    expect(afterDelStep.steps).toHaveLength(2);
    expect(afterDelStep.progress).toBe(100);

    // Filter by category and status
    const filteredHit = await app.inject({
      method: 'GET',
      url: '/api/goals?category=viagens&status=EM_ANDAMENTO',
      headers: { cookie: thiagoCookie },
    });
    expect(filteredHit.statusCode).toBe(200);
    expect((filteredHit.json() as { goals: GoalDto[] }).goals).toHaveLength(1);

    const filteredMiss = await app.inject({
      method: 'GET',
      url: '/api/goals?category=casa',
      headers: { cookie: thiagoCookie },
    });
    expect(filteredMiss.statusCode).toBe(200);
    expect((filteredMiss.json() as { goals: GoalDto[] }).goals).toHaveLength(0);

    // Delete goal
    const delGoalRes = await app.inject({
      method: 'DELETE',
      url: `/api/goals/${created.id}`,
      headers: { cookie: thiagoCookie },
    });
    expect(delGoalRes.statusCode).toBe(200);
    expect(delGoalRes.json()).toEqual({ ok: true });

    const delAgain = await app.inject({
      method: 'DELETE',
      url: `/api/goals/${created.id}`,
      headers: { cookie: thiagoCookie },
    });
    expect(delAgain.statusCode).toBe(404);

    const listAfterDelete = await app.inject({
      method: 'GET',
      url: '/api/goals',
      headers: { cookie: thiagoCookie },
    });
    expect((listAfterDelete.json() as { goals: GoalDto[] }).goals).toHaveLength(
      0,
    );

    await app.close();
  });

  it('tracks manualProgress on stepless goal and manages completedAt on status transitions', async () => {
    const { app, login, setNow } = await setupGoalsApp();
    const cookie = await login('thiago', 'thiago-strong-password');

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/goals',
      headers: { cookie },
      payload: {
        title: 'Reserva de emergência',
        category: 'financeiro',
        manualProgress: 35,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = goalDtoSchema.parse(createRes.json());
    expect(created.steps).toEqual([]);
    expect(created.manualProgress).toBe(35);
    expect(created.progress).toBe(35);
    expect(created.completedAt).toBeNull();

    const patchManualRes = await app.inject({
      method: 'PATCH',
      url: `/api/goals/${created.id}`,
      headers: { cookie },
      payload: { manualProgress: 80 },
    });
    expect(patchManualRes.statusCode).toBe(200);
    const updatedManual = goalDtoSchema.parse(patchManualRes.json());
    expect(updatedManual.manualProgress).toBe(80);
    expect(updatedManual.progress).toBe(80);

    // Mark CONCLUIDA -> completedAt populated
    setNow('2026-12-22T18:00:00.000Z');
    const completeRes = await app.inject({
      method: 'PATCH',
      url: `/api/goals/${created.id}`,
      headers: { cookie },
      payload: { status: 'CONCLUIDA' },
    });
    expect(completeRes.statusCode).toBe(200);
    const completed = goalDtoSchema.parse(completeRes.json());
    expect(completed.status).toBe('CONCLUIDA');
    expect(completed.completedAt).toBe('2026-12-22T18:00:00.000Z');

    // Leave CONCLUIDA -> completedAt cleared
    setNow('2026-12-23T10:00:00.000Z');
    const pauseRes = await app.inject({
      method: 'PATCH',
      url: `/api/goals/${created.id}`,
      headers: { cookie },
      payload: { status: 'PAUSADA' },
    });
    expect(pauseRes.statusCode).toBe(200);
    const paused = goalDtoSchema.parse(pauseRes.json());
    expect(paused.status).toBe('PAUSADA');
    expect(paused.completedAt).toBeNull();

    await app.close();
  });

  it('validates payloads and returns 404 for unknown/malformed IDs', async () => {
    const { app, login } = await setupGoalsApp();
    const cookie = await login('thiago', 'thiago-strong-password');
    const missingUuid = '00000000-0000-4000-8000-000000000099';

    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/goals',
          headers: { cookie },
          payload: { title: '' },
        })
      ).statusCode,
    ).toBe(400);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/goals?status=INVALID',
          headers: { cookie },
        })
      ).statusCode,
    ).toBe(400);

    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/goals/not-a-uuid',
          headers: { cookie },
          payload: { title: 'X' },
        })
      ).statusCode,
    ).toBe(404);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/goals/${missingUuid}/steps`,
          headers: { cookie },
          payload: { title: 'Passo órfão' },
        })
      ).statusCode,
    ).toBe(404);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/goals/${missingUuid}/promote-timeline`,
          headers: { cookie },
        })
      ).statusCode,
    ).toBe(404);

    await app.close();
  });

  it('enforces promote-timeline guards (400 not completed, 201 creates milestone, 409 duplicate and concurrent)', async () => {
    const { app, timelineService, login, setNow } = await setupGoalsApp();
    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');

    // Create EM_ANDAMENTO goal
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/goals',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Morar juntos',
        description: 'Primeiro apartamento do casal.',
        category: 'casa',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const goal = goalDtoSchema.parse(createRes.json());

    // Cannot promote while EM_ANDAMENTO -> 400
    const promoteEarly = await app.inject({
      method: 'POST',
      url: `/api/goals/${goal.id}/promote-timeline`,
      headers: { cookie: thiagoCookie },
    });
    expect(promoteEarly.statusCode).toBe(400);
    expect(await timelineService.listTimeline()).toHaveLength(0);

    // Pause -> still 400
    await app.inject({
      method: 'PATCH',
      url: `/api/goals/${goal.id}`,
      headers: { cookie: thiagoCookie },
      payload: { status: 'PAUSADA' },
    });
    const promotePaused = await app.inject({
      method: 'POST',
      url: `/api/goals/${goal.id}/promote-timeline`,
      headers: { cookie: thiagoCookie },
    });
    expect(promotePaused.statusCode).toBe(400);
    expect(await timelineService.listTimeline()).toHaveLength(0);

    // Complete on 2026-12-20
    setNow('2026-12-20T21:00:00.000Z');
    const completeRes = await app.inject({
      method: 'PATCH',
      url: `/api/goals/${goal.id}`,
      headers: { cookie: thiagoCookie },
      payload: { status: 'CONCLUIDA' },
    });
    expect(completeRes.statusCode).toBe(200);

    // Promote concurrently -> strictly one 201 and one 409, one timeline item
    setNow('2026-12-28T12:00:00.000Z');
    const [resA, resB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/goals/${goal.id}/promote-timeline`,
        headers: { cookie: thiagoCookie },
        payload: { isPublic: true },
      }),
      app.inject({
        method: 'POST',
        url: `/api/goals/${goal.id}/promote-timeline`,
        headers: { cookie: nathalyCookie },
        payload: { isPublic: true },
      }),
    ]);

    const codes = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
    expect(codes).toEqual([201, 409]);

    const winnerRes = resA.statusCode === 201 ? resA : resB;
    const promotedPayload = winnerRes.json() as {
      goal: GoalDto;
      timelineItem: TimelineItemDto;
    };
    const promotedGoal = goalDtoSchema.parse(promotedPayload.goal);
    const createdItem = timelineItemDtoSchema.parse(
      promotedPayload.timelineItem,
    );

    expect(promotedGoal.promotedTimelineItemId).toBe(createdItem.id);
    expect(createdItem.title).toBe('Morar juntos');
    expect(createdItem.description).toBe('Primeiro apartamento do casal.');
    expect(createdItem.eventDate).toBe('2026-12-20');
    expect(createdItem.isPublic).toBe(true);
    expect(createdItem.media).toEqual([]);

    // Sequential duplicate promotion -> 409
    const duplicateRes = await app.inject({
      method: 'POST',
      url: `/api/goals/${goal.id}/promote-timeline`,
      headers: { cookie: thiagoCookie },
    });
    expect(duplicateRes.statusCode).toBe(409);

    expect(await timelineService.listTimeline()).toHaveLength(1);

    await app.close();
  });

  it('executes createPgGoalsRepository.promoteGoalToTimeline atomically inside a single tx connection', async () => {
    const goalId = '11111111-1111-4111-8111-111111111111';
    const authorId = '22222222-2222-4222-8222-222222222222';
    const timelineItemId = '33333333-3333-4333-8333-333333333333';
    const completedAt = new Date('2026-12-20T21:00:00.000Z');
    const now = new Date('2026-12-28T12:00:00.000Z');

    const ops: string[] = [];
    const buildTx = (failUpdate: boolean) => {
      let selectCount = 0;
      return {
        select: () => ({
          from: () => {
            selectCount += 1;
            const call = selectCount;
            if (call === 1) {
              ops.push('select:goals:for-update');
              return {
                where: () => ({
                  for: async (mode: string) => {
                    expect(mode).toBe('update');
                    return [
                      {
                        id: goalId,
                        title: 'Morar juntos',
                        description: 'Primeiro apê',
                        category: 'casa',
                        targetDate: null,
                        status: 'CONCLUIDA',
                        manualProgress: 100,
                        promotedTimelineItemId: null,
                        completedAt,
                        createdByUserId: authorId,
                        createdAt: completedAt,
                        updatedAt: completedAt,
                      },
                    ];
                  },
                }),
              };
            }
            if (call === 2) {
              ops.push('select:users');
              return {
                where: () => ({
                  limit: async () => [
                    {
                      id: authorId,
                      username: 'thiago',
                      displayName: 'Thiago',
                    },
                  ],
                }),
              };
            }
            ops.push('select:goal_steps');
            return {
              where: () => ({
                orderBy: async () => [],
              }),
            };
          },
        }),
        insert: (table: unknown) => {
          expect(table).toBe(timelineItems);
          ops.push('insert:timeline_items');
          return {
            values: (values: Record<string, unknown>) => ({
              returning: async () => [
                {
                  id: timelineItemId,
                  title: values.title,
                  description: values.description,
                  eventDate: values.eventDate,
                  locationName: null,
                  lat: null,
                  lng: null,
                  isPublic: values.isPublic,
                  createdAt: now,
                },
              ],
            }),
          };
        },
        update: (table: unknown) => {
          expect(table).toBe(goals);
          ops.push('update:goals');
          return {
            set: (patch: Record<string, unknown>) => {
              expect(patch.promotedTimelineItemId).toBe(timelineItemId);
              return {
                where: () => ({
                  returning: async () => {
                    if (failUpdate) {
                      throw new Error('simulated update failure');
                    }
                    return [
                      {
                        id: goalId,
                        title: 'Morar juntos',
                        description: 'Primeiro apê',
                        category: 'casa',
                        targetDate: null,
                        status: 'CONCLUIDA',
                        manualProgress: 100,
                        promotedTimelineItemId: timelineItemId,
                        completedAt,
                        createdByUserId: authorId,
                        createdAt: completedAt,
                        updatedAt: now,
                      },
                    ];
                  },
                }),
              };
            },
          };
        },
      };
    };

    // Happy path: single transaction performs all reads + both writes sequentially
    let txCalls = 0;
    const fakeDbOk = {
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        txCalls += 1;
        return fn(buildTx(false));
      },
    } as unknown as AppDatabase;

    const okRepo = createPgGoalsRepository(fakeDbOk);
    const result = await okRepo.promoteGoalToTimeline({
      goalId,
      authorId,
      isPublic: true,
      timestamp: now,
    });
    expect(txCalls).toBe(1);
    expect(ops).toEqual([
      'select:goals:for-update',
      'select:users',
      'select:goal_steps',
      'insert:timeline_items',
      'update:goals',
    ]);
    expect(result.goal.promotedTimelineItemId).toBe(timelineItemId);
    expect(result.timelineItem.id).toBe(timelineItemId);
    expect(result.timelineItem.eventDate).toBe('2026-12-20');
    expect(result.timelineItem.author).toEqual({
      id: authorId,
      username: 'thiago',
      displayName: 'Thiago',
    });

    // Failure path: update failure propagates directly so PG rolls back the insert too
    ops.length = 0;
    const fakeDbFail = {
      transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(buildTx(true)),
    } as unknown as AppDatabase;
    const failRepo = createPgGoalsRepository(fakeDbFail);
    await expect(
      failRepo.promoteGoalToTimeline({
        goalId,
        authorId,
        isPublic: false,
        timestamp: now,
      }),
    ).rejects.toThrow('simulated update failure');
    expect(ops).toEqual([
      'select:goals:for-update',
      'select:users',
      'select:goal_steps',
      'insert:timeline_items',
      'update:goals',
    ]);
  });
});
