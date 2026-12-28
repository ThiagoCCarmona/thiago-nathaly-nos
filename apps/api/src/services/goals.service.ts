import {
  computeGoalProgress,
  createTimelineItemSchema,
  goalDtoSchema,
  timelineItemDtoSchema,
  usernameSchema,
  type CreateGoalInput,
  type CreateGoalStepInput,
  type GoalCategory,
  type GoalDto,
  type GoalStatus,
  type GoalStepDto,
  type TimelineItemDto,
  type UpdateGoalInput,
  type UpdateGoalStepInput,
} from '@nos/shared';
import { and, asc, desc, eq, inArray, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { goals, goalSteps, timelineItems, users } from '../db/schema.js';
import { isUuid } from './media.service.js';

/** Raised when a goal request fails domain validation (HTTP 400). */
export class GoalsValidationError extends Error {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'GoalsValidationError';
  }
}

/** Raised when a requested goal or step does not exist (HTTP 404). */
export class GoalsNotFoundError extends Error {
  readonly statusCode = 404;

  constructor(message = 'Meta não encontrada') {
    super(message);
    this.name = 'GoalsNotFoundError';
  }
}

/** Raised when a goal has already been promoted to the timeline (HTTP 409). */
export class GoalsConflictError extends Error {
  readonly statusCode = 409;

  constructor(message = 'Esta meta já foi promovida para a timeline') {
    super(message);
    this.name = 'GoalsConflictError';
  }
}

export interface ListGoalsFilter {
  status?: GoalStatus;
  category?: GoalCategory;
}

export interface CreateGoalRecordInput {
  title: string;
  description: string | null;
  category: GoalCategory;
  targetDate: string | null;
  manualProgress: number | null;
  steps: string[];
  createdByUserId: string;
  timestamp: Date;
}

export interface UpdateGoalRecordInput {
  title?: string;
  description?: string | null;
  category?: GoalCategory;
  targetDate?: string | null;
  status?: GoalStatus;
  manualProgress?: number | null;
  timestamp: Date;
}

export interface PromoteGoalResult {
  goal: GoalDto;
  timelineItem: TimelineItemDto;
}

export interface PromoteGoalToTimelineRecordInput {
  goalId: string;
  authorId: string;
  isPublic: boolean;
  timestamp: Date;
}

export interface GoalsRepository {
  listGoals(filter: ListGoalsFilter): Promise<GoalDto[]>;
  createGoal(input: CreateGoalRecordInput): Promise<GoalDto>;
  updateGoal(
    id: string,
    input: UpdateGoalRecordInput,
  ): Promise<GoalDto | null>;
  deleteGoal(id: string): Promise<boolean>;
  addStep(
    goalId: string,
    input: CreateGoalStepInput,
    timestamp: Date,
  ): Promise<GoalDto | null>;
  updateStep(
    goalId: string,
    stepId: string,
    input: UpdateGoalStepInput,
    timestamp: Date,
  ): Promise<GoalDto | null>;
  deleteStep(
    goalId: string,
    stepId: string,
    timestamp: Date,
  ): Promise<GoalDto | null>;
  promoteGoalToTimeline(
    input: PromoteGoalToTimelineRecordInput,
  ): Promise<PromoteGoalResult>;
}

export interface GoalsServiceDependencies {
  now?: () => Date;
}

export interface GoalsService {
  listGoals(filter: ListGoalsFilter): Promise<GoalDto[]>;
  createGoal(authorId: string, input: CreateGoalInput): Promise<GoalDto>;
  updateGoal(id: string, input: UpdateGoalInput): Promise<GoalDto | null>;
  deleteGoal(id: string): Promise<boolean>;
  addStep(goalId: string, input: CreateGoalStepInput): Promise<GoalDto | null>;
  updateStep(
    goalId: string,
    stepId: string,
    input: UpdateGoalStepInput,
  ): Promise<GoalDto | null>;
  deleteStep(goalId: string, stepId: string): Promise<GoalDto | null>;
  promoteToTimeline(
    goalId: string,
    actorId: string,
    options?: { isPublic?: boolean },
  ): Promise<PromoteGoalResult>;
}

interface GoalRow {
  id: string;
  title: string;
  description: string | null;
  category: GoalCategory;
  targetDate: string | null;
  status: GoalStatus;
  manualProgress: number | null;
  promotedTimelineItemId: string | null;
  completedAt: Date | null;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

interface GoalStepRow {
  id: string;
  goalId: string;
  title: string;
  done: boolean;
  sortOrder: number;
}

function toGoalDto(row: GoalRow, steps: readonly GoalStepRow[]): GoalDto {
  const sortedSteps: GoalStepDto[] = [...steps]
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) {
        return a.sortOrder - b.sortOrder;
      }
      return a.id.localeCompare(b.id);
    })
    .map((step) => ({
      id: step.id,
      goalId: step.goalId,
      title: step.title,
      done: step.done,
      sortOrder: step.sortOrder,
    }));

  return goalDtoSchema.parse({
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    targetDate: row.targetDate,
    status: row.status,
    manualProgress: row.manualProgress,
    progress: computeGoalProgress(sortedSteps, row.manualProgress, row.status),
    steps: sortedSteps,
    promotedTimelineItemId: row.promotedTimelineItemId,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

const goalSelectColumns = {
  id: goals.id,
  title: goals.title,
  description: goals.description,
  category: goals.category,
  targetDate: goals.targetDate,
  status: goals.status,
  manualProgress: goals.manualProgress,
  promotedTimelineItemId: goals.promotedTimelineItemId,
  completedAt: goals.completedAt,
  createdByUserId: goals.createdByUserId,
  createdAt: goals.createdAt,
  updatedAt: goals.updatedAt,
};

const stepSelectColumns = {
  id: goalSteps.id,
  goalId: goalSteps.goalId,
  title: goalSteps.title,
  done: goalSteps.done,
  sortOrder: goalSteps.sortOrder,
};

async function hydrateGoals(
  db: AppDatabase | Parameters<Parameters<AppDatabase['transaction']>[0]>[0],
  rows: readonly GoalRow[],
): Promise<GoalDto[]> {
  if (rows.length === 0) {
    return [];
  }

  const goalIds = rows.map((row) => row.id);
  const stepRows = await db
    .select(stepSelectColumns)
    .from(goalSteps)
    .where(inArray(goalSteps.goalId, goalIds))
    .orderBy(asc(goalSteps.sortOrder), asc(goalSteps.id));

  const stepsByGoal = new Map<string, GoalStepRow[]>();
  for (const step of stepRows) {
    const list = stepsByGoal.get(step.goalId) ?? [];
    list.push(step);
    stepsByGoal.set(step.goalId, list);
  }

  return rows.map((row) => toGoalDto(row, stepsByGoal.get(row.id) ?? []));
}

/** PostgreSQL-backed GoalsRepository powered by Drizzle ORM. */
export function createPgGoalsRepository(db: AppDatabase): GoalsRepository {
  return {
    async listGoals(filter: ListGoalsFilter): Promise<GoalDto[]> {
      const conditions: SQL[] = [];
      if (filter.status !== undefined) {
        conditions.push(eq(goals.status, filter.status));
      }
      if (filter.category !== undefined) {
        conditions.push(eq(goals.category, filter.category));
      }

      const baseQuery = db.select(goalSelectColumns).from(goals);
      const filtered =
        conditions.length > 0 ? baseQuery.where(and(...conditions)) : baseQuery;
      const rows = await filtered.orderBy(
        desc(goals.createdAt),
        desc(goals.id),
      );
      return hydrateGoals(db, rows);
    },

    async createGoal(input: CreateGoalRecordInput): Promise<GoalDto> {
      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(goals)
          .values({
            title: input.title,
            description: input.description,
            category: input.category,
            targetDate: input.targetDate,
            status: 'EM_ANDAMENTO',
            manualProgress: input.manualProgress,
            promotedTimelineItemId: null,
            completedAt: null,
            createdByUserId: input.createdByUserId,
            createdAt: input.timestamp,
            updatedAt: input.timestamp,
          })
          .returning(goalSelectColumns);

        if (!inserted) {
          throw new Error('Failed to create goal');
        }

        let insertedSteps: GoalStepRow[] = [];
        if (input.steps.length > 0) {
          insertedSteps = await tx
            .insert(goalSteps)
            .values(
              input.steps.map((title, index) => ({
                goalId: inserted.id,
                title,
                done: false,
                sortOrder: index,
              })),
            )
            .returning(stepSelectColumns);
        }

        return toGoalDto(inserted, insertedSteps);
      });

      return created;
    },

    async updateGoal(
      id: string,
      input: UpdateGoalRecordInput,
    ): Promise<GoalDto | null> {
      if (!isUuid(id)) {
        return null;
      }

      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select(goalSelectColumns)
          .from(goals)
          .where(eq(goals.id, id))
          .for('update');

        if (!existing) {
          return null;
        }

        const updates: Partial<typeof goals.$inferInsert> = {
          updatedAt: input.timestamp,
        };
        if (input.title !== undefined) updates.title = input.title;
        if (input.description !== undefined) {
          updates.description = input.description;
        }
        if (input.category !== undefined) updates.category = input.category;
        if (input.targetDate !== undefined) {
          updates.targetDate = input.targetDate;
        }
        if (input.manualProgress !== undefined) {
          updates.manualProgress = input.manualProgress;
        }
        if (input.status !== undefined) {
          updates.status = input.status;
          if (
            input.status === 'CONCLUIDA' &&
            existing.status !== 'CONCLUIDA'
          ) {
            updates.completedAt = input.timestamp;
          } else if (
            input.status !== 'CONCLUIDA' &&
            existing.status === 'CONCLUIDA'
          ) {
            updates.completedAt = null;
          }
        }

        const [updated] = await tx
          .update(goals)
          .set(updates)
          .where(eq(goals.id, id))
          .returning(goalSelectColumns);

        if (!updated) {
          return null;
        }

        const steps = await tx
          .select(stepSelectColumns)
          .from(goalSteps)
          .where(eq(goalSteps.goalId, id))
          .orderBy(asc(goalSteps.sortOrder), asc(goalSteps.id));

        return toGoalDto(updated, steps);
      });
    },

    async deleteGoal(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      const deleted = await db
        .delete(goals)
        .where(eq(goals.id, id))
        .returning({ id: goals.id });
      return deleted.length > 0;
    },

    async addStep(
      goalId: string,
      input: CreateGoalStepInput,
      timestamp: Date,
    ): Promise<GoalDto | null> {
      if (!isUuid(goalId)) {
        return null;
      }

      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select(goalSelectColumns)
          .from(goals)
          .where(eq(goals.id, goalId))
          .for('update');

        if (!existing) {
          return null;
        }

        await tx.insert(goalSteps).values({
          goalId,
          title: input.title,
          done: false,
          sortOrder: input.sortOrder,
        });

        const [updatedGoal] = await tx
          .update(goals)
          .set({ updatedAt: timestamp })
          .where(eq(goals.id, goalId))
          .returning(goalSelectColumns);

        const steps = await tx
          .select(stepSelectColumns)
          .from(goalSteps)
          .where(eq(goalSteps.goalId, goalId))
          .orderBy(asc(goalSteps.sortOrder), asc(goalSteps.id));

        return toGoalDto(updatedGoal ?? existing, steps);
      });
    },

    async updateStep(
      goalId: string,
      stepId: string,
      input: UpdateGoalStepInput,
      timestamp: Date,
    ): Promise<GoalDto | null> {
      if (!isUuid(goalId) || !isUuid(stepId)) {
        return null;
      }

      return db.transaction(async (tx) => {
        const [existingGoal] = await tx
          .select(goalSelectColumns)
          .from(goals)
          .where(eq(goals.id, goalId))
          .for('update');

        if (!existingGoal) {
          return null;
        }

        const updates: Partial<typeof goalSteps.$inferInsert> = {};
        if (input.title !== undefined) updates.title = input.title;
        if (input.done !== undefined) updates.done = input.done;
        if (input.sortOrder !== undefined) updates.sortOrder = input.sortOrder;

        if (Object.keys(updates).length > 0) {
          const [updatedStep] = await tx
            .update(goalSteps)
            .set(updates)
            .where(and(eq(goalSteps.id, stepId), eq(goalSteps.goalId, goalId)))
            .returning(stepSelectColumns);

          if (!updatedStep) {
            return null;
          }
        } else {
          const [foundStep] = await tx
            .select({ id: goalSteps.id })
            .from(goalSteps)
            .where(and(eq(goalSteps.id, stepId), eq(goalSteps.goalId, goalId)))
            .limit(1);

          if (!foundStep) {
            return null;
          }
        }

        const [updatedGoal] = await tx
          .update(goals)
          .set({ updatedAt: timestamp })
          .where(eq(goals.id, goalId))
          .returning(goalSelectColumns);

        const steps = await tx
          .select(stepSelectColumns)
          .from(goalSteps)
          .where(eq(goalSteps.goalId, goalId))
          .orderBy(asc(goalSteps.sortOrder), asc(goalSteps.id));

        return toGoalDto(updatedGoal ?? existingGoal, steps);
      });
    },

    async deleteStep(
      goalId: string,
      stepId: string,
      timestamp: Date,
    ): Promise<GoalDto | null> {
      if (!isUuid(goalId) || !isUuid(stepId)) {
        return null;
      }

      return db.transaction(async (tx) => {
        const [existingGoal] = await tx
          .select(goalSelectColumns)
          .from(goals)
          .where(eq(goals.id, goalId))
          .for('update');

        if (!existingGoal) {
          return null;
        }

        const deleted = await tx
          .delete(goalSteps)
          .where(and(eq(goalSteps.id, stepId), eq(goalSteps.goalId, goalId)))
          .returning({ id: goalSteps.id });

        if (deleted.length === 0) {
          return null;
        }

        const [updatedGoal] = await tx
          .update(goals)
          .set({ updatedAt: timestamp })
          .where(eq(goals.id, goalId))
          .returning(goalSelectColumns);

        const steps = await tx
          .select(stepSelectColumns)
          .from(goalSteps)
          .where(eq(goalSteps.goalId, goalId))
          .orderBy(asc(goalSteps.sortOrder), asc(goalSteps.id));

        return toGoalDto(updatedGoal ?? existingGoal, steps);
      });
    },

    async promoteGoalToTimeline(
      input: PromoteGoalToTimelineRecordInput,
    ): Promise<PromoteGoalResult> {
      if (!isUuid(input.goalId)) {
        throw new GoalsNotFoundError();
      }
      if (!isUuid(input.authorId)) {
        throw new GoalsNotFoundError('Usuário autor não encontrado');
      }

      return db.transaction(async (tx) => {
        const [locked] = await tx
          .select(goalSelectColumns)
          .from(goals)
          .where(eq(goals.id, input.goalId))
          .for('update');

        if (!locked) {
          throw new GoalsNotFoundError();
        }
        if (locked.status !== 'CONCLUIDA') {
          throw new GoalsValidationError(
            'Apenas metas concluídas podem ser promovidas para a timeline',
          );
        }
        if (locked.promotedTimelineItemId !== null) {
          throw new GoalsConflictError();
        }

        const [author] = await tx
          .select({
            id: users.id,
            username: users.username,
            displayName: users.displayName,
          })
          .from(users)
          .where(eq(users.id, input.authorId))
          .limit(1);

        if (!author) {
          throw new GoalsNotFoundError('Usuário autor não encontrado');
        }

        const parsedUsername = usernameSchema.safeParse(author.username);
        if (!parsedUsername.success) {
          throw new Error(
            `Invalid couple username in goal promotion: ${author.username}`,
          );
        }

        const steps = await tx
          .select(stepSelectColumns)
          .from(goalSteps)
          .where(eq(goalSteps.goalId, locked.id))
          .orderBy(asc(goalSteps.sortOrder), asc(goalSteps.id));

        const eventDate = (
          locked.completedAt ?? input.timestamp
        )
          .toISOString()
          .slice(0, 10);

        const validatedTimelineInput = createTimelineItemSchema.parse({
          title: locked.title,
          description: locked.description,
          eventDate,
          locationName: null,
          lat: null,
          lng: null,
          mediaIds: [],
          isPublic: input.isPublic,
        });

        const [insertedItem] = await tx
          .insert(timelineItems)
          .values({
            authorId: author.id,
            title: validatedTimelineInput.title,
            description: validatedTimelineInput.description ?? null,
            eventDate: validatedTimelineInput.eventDate,
            locationName: null,
            lat: null,
            lng: null,
            isPublic: validatedTimelineInput.isPublic,
          })
          .returning({
            id: timelineItems.id,
            title: timelineItems.title,
            description: timelineItems.description,
            eventDate: timelineItems.eventDate,
            locationName: timelineItems.locationName,
            lat: timelineItems.lat,
            lng: timelineItems.lng,
            isPublic: timelineItems.isPublic,
            createdAt: timelineItems.createdAt,
          });

        if (!insertedItem) {
          throw new Error('Failed to create timeline item from goal');
        }

        const [updated] = await tx
          .update(goals)
          .set({
            promotedTimelineItemId: insertedItem.id,
            updatedAt: input.timestamp,
          })
          .where(eq(goals.id, locked.id))
          .returning(goalSelectColumns);

        if (!updated) {
          throw new Error('Failed to link promoted timeline item to goal');
        }

        const timelineItem = timelineItemDtoSchema.parse({
          id: insertedItem.id,
          author: {
            id: author.id,
            username: parsedUsername.data,
            displayName: author.displayName,
          },
          title: insertedItem.title,
          description: insertedItem.description,
          eventDate: insertedItem.eventDate,
          locationName: insertedItem.locationName,
          lat: insertedItem.lat,
          lng: insertedItem.lng,
          media: [],
          isPublic: insertedItem.isPublic,
          createdAt: insertedItem.createdAt.toISOString(),
        });

        return {
          goal: toGoalDto(updated, steps),
          timelineItem,
        };
      });
    },
  };
}

/**
 * Couple Goals service managing goals, checklist steps, computed progress,
 * completion timestamps, and atomic one-time promotion into the couple timeline.
 */
export function createGoalsService(
  repo: GoalsRepository,
  deps?: GoalsServiceDependencies,
): GoalsService {
  const now = deps?.now ?? (() => new Date());

  return {
    async listGoals(filter: ListGoalsFilter): Promise<GoalDto[]> {
      return repo.listGoals(filter);
    },

    async createGoal(
      authorId: string,
      input: CreateGoalInput,
    ): Promise<GoalDto> {
      return repo.createGoal({
        title: input.title,
        description: input.description ?? null,
        category: input.category,
        targetDate: input.targetDate ?? null,
        manualProgress: input.manualProgress ?? null,
        steps: input.steps,
        createdByUserId: authorId,
        timestamp: new Date(now().getTime()),
      });
    },

    async updateGoal(
      id: string,
      input: UpdateGoalInput,
    ): Promise<GoalDto | null> {
      if (!isUuid(id)) {
        return null;
      }

      const patch: UpdateGoalRecordInput = {
        timestamp: new Date(now().getTime()),
      };
      if (input.title !== undefined) patch.title = input.title;
      if (input.description !== undefined) patch.description = input.description;
      if (input.category !== undefined) patch.category = input.category;
      if (input.targetDate !== undefined) patch.targetDate = input.targetDate;
      if (input.status !== undefined) patch.status = input.status;
      if (input.manualProgress !== undefined) {
        patch.manualProgress = input.manualProgress;
      }

      return repo.updateGoal(id, patch);
    },

    async deleteGoal(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      return repo.deleteGoal(id);
    },

    async addStep(
      goalId: string,
      input: CreateGoalStepInput,
    ): Promise<GoalDto | null> {
      if (!isUuid(goalId)) {
        return null;
      }
      return repo.addStep(goalId, input, new Date(now().getTime()));
    },

    async updateStep(
      goalId: string,
      stepId: string,
      input: UpdateGoalStepInput,
    ): Promise<GoalDto | null> {
      if (!isUuid(goalId) || !isUuid(stepId)) {
        return null;
      }
      return repo.updateStep(goalId, stepId, input, new Date(now().getTime()));
    },

    async deleteStep(
      goalId: string,
      stepId: string,
    ): Promise<GoalDto | null> {
      if (!isUuid(goalId) || !isUuid(stepId)) {
        return null;
      }
      return repo.deleteStep(goalId, stepId, new Date(now().getTime()));
    },

    async promoteToTimeline(
      goalId: string,
      actorId: string,
      options?: { isPublic?: boolean },
    ): Promise<PromoteGoalResult> {
      if (!isUuid(goalId)) {
        throw new GoalsNotFoundError();
      }

      return repo.promoteGoalToTimeline({
        goalId,
        authorId: actorId,
        isPublic: options?.isPublic ?? false,
        timestamp: new Date(now().getTime()),
      });
    },
  };
}
