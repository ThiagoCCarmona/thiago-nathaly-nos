import { randomUUID } from 'node:crypto';
import {
  computeGoalProgress,
  createTimelineItemSchema,
  type CreateGoalStepInput,
  type GoalCategory,
  type GoalDto,
  type GoalStatus,
  type GoalStepDto,
  type UpdateGoalStepInput,
} from '@nos/shared';
import {
  GoalsConflictError,
  GoalsNotFoundError,
  GoalsValidationError,
  type CreateGoalRecordInput,
  type GoalsRepository,
  type ListGoalsFilter,
  type PromoteGoalResult,
  type PromoteGoalToTimelineRecordInput,
  type UpdateGoalRecordInput,
} from './goals.service.js';
import { isUuid } from './media.service.js';
import type { TimelineService } from './timeline.service.js';

export interface InMemoryGoalsRepositoryOptions {
  timelineService: Pick<TimelineService, 'createTimelineItem'>;
  now?: () => Date;
}

interface StoredGoal {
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

interface StoredStep {
  id: string;
  goalId: string;
  title: string;
  done: boolean;
  sortOrder: number;
}

/**
 * Deterministic in-memory GoalsRepository mirroring PG constraints and row
 * locking (serialized per goal for concurrent promotion tests).
 */
export function createInMemoryGoalsRepository(
  options: InMemoryGoalsRepositoryOptions,
): GoalsRepository {
  const goalsById = new Map<string, StoredGoal>();
  const stepsByGoal = new Map<string, StoredStep[]>();
  const locks = new Map<string, Promise<void>>();

  async function withGoalLock<T>(
    goalId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const previous = locks.get(goalId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    locks.set(goalId, previous.then(() => current));
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(goalId) === current) {
        locks.delete(goalId);
      }
    }
  }

  function toDto(goal: StoredGoal): GoalDto {
    const steps: GoalStepDto[] = [...(stepsByGoal.get(goal.id) ?? [])]
      .sort((a, b) => {
        if (a.sortOrder !== b.sortOrder) {
          return a.sortOrder - b.sortOrder;
        }
        return a.id.localeCompare(b.id);
      })
      .map((step) => ({ ...step }));

    return {
      id: goal.id,
      title: goal.title,
      description: goal.description,
      category: goal.category,
      targetDate: goal.targetDate,
      status: goal.status,
      manualProgress: goal.manualProgress,
      progress: computeGoalProgress(steps, goal.manualProgress, goal.status),
      steps,
      promotedTimelineItemId: goal.promotedTimelineItemId,
      completedAt: goal.completedAt ? goal.completedAt.toISOString() : null,
      createdByUserId: goal.createdByUserId,
      createdAt: goal.createdAt.toISOString(),
      updatedAt: goal.updatedAt.toISOString(),
    };
  }

  return {
    async listGoals(filter: ListGoalsFilter): Promise<GoalDto[]> {
      return [...goalsById.values()]
        .filter((goal) => {
          if (filter.status !== undefined && goal.status !== filter.status) {
            return false;
          }
          if (
            filter.category !== undefined &&
            goal.category !== filter.category
          ) {
            return false;
          }
          return true;
        })
        .sort((a, b) => {
          const diff = b.createdAt.getTime() - a.createdAt.getTime();
          if (diff !== 0) return diff;
          return b.id.localeCompare(a.id);
        })
        .map(toDto);
    },

    async createGoal(input: CreateGoalRecordInput): Promise<GoalDto> {
      const id = randomUUID();
      const stored: StoredGoal = {
        id,
        title: input.title,
        description: input.description,
        category: input.category,
        targetDate: input.targetDate,
        status: 'EM_ANDAMENTO',
        manualProgress: input.manualProgress,
        promotedTimelineItemId: null,
        completedAt: null,
        createdByUserId: input.createdByUserId,
        createdAt: new Date(input.timestamp.getTime()),
        updatedAt: new Date(input.timestamp.getTime()),
      };
      goalsById.set(id, stored);
      stepsByGoal.set(
        id,
        input.steps.map((title, index) => ({
          id: randomUUID(),
          goalId: id,
          title,
          done: false,
          sortOrder: index,
        })),
      );
      return toDto(stored);
    },

    async updateGoal(
      id: string,
      input: UpdateGoalRecordInput,
    ): Promise<GoalDto | null> {
      if (!isUuid(id)) {
        return null;
      }
      return withGoalLock(id, async () => {
        const existing = goalsById.get(id);
        if (!existing) {
          return null;
        }
        if (input.title !== undefined) existing.title = input.title;
        if (input.description !== undefined) {
          existing.description = input.description;
        }
        if (input.category !== undefined) existing.category = input.category;
        if (input.targetDate !== undefined) {
          existing.targetDate = input.targetDate;
        }
        if (input.manualProgress !== undefined) {
          existing.manualProgress = input.manualProgress;
        }
        if (input.status !== undefined) {
          const prevStatus = existing.status;
          existing.status = input.status;
          if (input.status === 'CONCLUIDA' && prevStatus !== 'CONCLUIDA') {
            existing.completedAt = new Date(input.timestamp.getTime());
          } else if (
            input.status !== 'CONCLUIDA' &&
            prevStatus === 'CONCLUIDA'
          ) {
            existing.completedAt = null;
          }
        }
        existing.updatedAt = new Date(input.timestamp.getTime());
        return toDto(existing);
      });
    },

    async deleteGoal(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      return withGoalLock(id, async () => {
        const existed = goalsById.delete(id);
        if (existed) {
          stepsByGoal.delete(id);
        }
        return existed;
      });
    },

    async addStep(
      goalId: string,
      input: CreateGoalStepInput,
      timestamp: Date,
    ): Promise<GoalDto | null> {
      if (!isUuid(goalId)) {
        return null;
      }
      return withGoalLock(goalId, async () => {
        const existing = goalsById.get(goalId);
        if (!existing) {
          return null;
        }
        const steps = stepsByGoal.get(goalId) ?? [];
        steps.push({
          id: randomUUID(),
          goalId,
          title: input.title,
          done: false,
          sortOrder: input.sortOrder,
        });
        stepsByGoal.set(goalId, steps);
        existing.updatedAt = new Date(timestamp.getTime());
        return toDto(existing);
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
      return withGoalLock(goalId, async () => {
        const existing = goalsById.get(goalId);
        if (!existing) {
          return null;
        }
        const steps = stepsByGoal.get(goalId) ?? [];
        const target = steps.find((step) => step.id === stepId);
        if (!target) {
          return null;
        }
        if (input.title !== undefined) target.title = input.title;
        if (input.done !== undefined) target.done = input.done;
        if (input.sortOrder !== undefined) target.sortOrder = input.sortOrder;
        existing.updatedAt = new Date(timestamp.getTime());
        return toDto(existing);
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
      return withGoalLock(goalId, async () => {
        const existing = goalsById.get(goalId);
        if (!existing) {
          return null;
        }
        const steps = stepsByGoal.get(goalId) ?? [];
        const index = steps.findIndex((step) => step.id === stepId);
        if (index === -1) {
          return null;
        }
        steps.splice(index, 1);
        stepsByGoal.set(goalId, steps);
        existing.updatedAt = new Date(timestamp.getTime());
        return toDto(existing);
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
      return withGoalLock(input.goalId, async () => {
        const existing = goalsById.get(input.goalId);
        if (!existing) {
          throw new GoalsNotFoundError();
        }
        if (existing.status !== 'CONCLUIDA') {
          throw new GoalsValidationError(
            'Apenas metas concluídas podem ser promovidas para a timeline',
          );
        }
        if (existing.promotedTimelineItemId !== null) {
          throw new GoalsConflictError();
        }

        const eventDate = (existing.completedAt ?? input.timestamp)
          .toISOString()
          .slice(0, 10);
        const validatedTimelineInput = createTimelineItemSchema.parse({
          title: existing.title,
          description: existing.description,
          eventDate,
          locationName: null,
          lat: null,
          lng: null,
          mediaIds: [],
          isPublic: input.isPublic,
        });

        const timelineItem = await options.timelineService.createTimelineItem(
          input.authorId,
          validatedTimelineInput,
        );
        existing.promotedTimelineItemId = timelineItem.id;
        existing.updatedAt = new Date(input.timestamp.getTime());

        return {
          goal: toDto(existing),
          timelineItem,
        };
      });
    },
  };
}
