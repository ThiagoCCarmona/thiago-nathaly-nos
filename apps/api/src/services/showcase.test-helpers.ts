import { randomUUID } from 'node:crypto';
import type { UpdateCoupleSettingsInput } from '@nos/shared';
import { isUuid } from './media.service.js';
import type {
  CounterRecord,
  CoupleSettingsRecord,
  CreateCounterRecordInput,
  ResetCounterResult,
  ShowcaseRepository,
  UpdateCounterRecordInput,
} from './showcase.service.js';

export interface InMemoryShowcaseRepositoryOptions {
  now?: () => Date;
}

export interface InMemoryShowcaseRepository extends ShowcaseRepository {
  isMediaPubliclyLinked(mediaId: string): boolean;
}

function cloneCounter(record: CounterRecord): CounterRecord {
  return {
    ...record,
    updatedAt: new Date(record.updatedAt.getTime()),
  };
}

/**
 * Deterministic in-memory ShowcaseRepository for unit and route integration tests.
 * Shares sorting, cloning, UUID checks, and live public_cover link contracts with PG.
 */
export function createInMemoryShowcaseRepository(
  opts?: InMemoryShowcaseRepositoryOptions,
): InMemoryShowcaseRepository {
  const now = opts?.now ?? (() => new Date());
  const settings: CoupleSettingsRecord = {
    publicCoverMediaId: null,
    publicSubtitle: null,
    regionCity: null,
  };
  const countersById = new Map<string, CounterRecord>();

  return {
    async getCoupleSettings(): Promise<CoupleSettingsRecord> {
      return { ...settings };
    },

    async updateCoupleSettings(
      input: UpdateCoupleSettingsInput,
    ): Promise<CoupleSettingsRecord> {
      if (input.publicCoverMediaId !== undefined) {
        settings.publicCoverMediaId = input.publicCoverMediaId;
      }
      if (input.publicSubtitle !== undefined) {
        settings.publicSubtitle = input.publicSubtitle;
      }
      if (input.regionCity !== undefined) {
        settings.regionCity = input.regionCity;
      }
      return { ...settings };
    },

    async listCounters(onlyPublic: boolean): Promise<CounterRecord[]> {
      return [...countersById.values()]
        .filter((counter) => (onlyPublic ? counter.isPublic : true))
        .sort((a, b) => {
          if (a.sortOrder !== b.sortOrder) {
            return a.sortOrder - b.sortOrder;
          }
          const titleDiff = a.title.localeCompare(b.title);
          if (titleDiff !== 0) {
            return titleDiff;
          }
          return a.id.localeCompare(b.id);
        })
        .map(cloneCounter);
    },

    async findCounterById(id: string): Promise<CounterRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const counter = countersById.get(id);
      return counter ? cloneCounter(counter) : null;
    },

    async createCounter(input: CreateCounterRecordInput): Promise<CounterRecord> {
      const record: CounterRecord = {
        id: randomUUID(),
        title: input.title,
        mode: input.mode,
        referenceDate: input.referenceDate,
        accentColor: input.accentColor,
        isPublic: input.isPublic,
        showInCalendar: input.showInCalendar,
        sortOrder: input.sortOrder,
        updatedAt: new Date(now().getTime()),
      };
      countersById.set(record.id, record);
      return cloneCounter(record);
    },

    async updateCounter(
      id: string,
      input: UpdateCounterRecordInput,
    ): Promise<CounterRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const counter = countersById.get(id);
      if (!counter) {
        return null;
      }
      if (input.title !== undefined) counter.title = input.title;
      if (input.mode !== undefined) counter.mode = input.mode;
      if (input.referenceDate !== undefined) {
        counter.referenceDate = input.referenceDate;
      }
      if (input.accentColor !== undefined) {
        counter.accentColor = input.accentColor;
      }
      if (input.isPublic !== undefined) counter.isPublic = input.isPublic;
      if (input.showInCalendar !== undefined) {
        counter.showInCalendar = input.showInCalendar;
      }
      if (input.sortOrder !== undefined) counter.sortOrder = input.sortOrder;
      counter.updatedAt = new Date(now().getTime());
      return cloneCounter(counter);
    },

    async resetCounter(
      id: string,
      referenceDate: string,
    ): Promise<ResetCounterResult> {
      if (!isUuid(id)) {
        return { status: 'not_found' };
      }
      const counter = countersById.get(id);
      if (!counter) {
        return { status: 'not_found' };
      }
      if (counter.mode !== 'since_reset') {
        return { status: 'wrong_mode' };
      }
      counter.referenceDate = referenceDate;
      counter.updatedAt = new Date(now().getTime());
      return { status: 'updated', counter: cloneCounter(counter) };
    },

    async deleteCounter(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      return countersById.delete(id);
    },

    isMediaPubliclyLinked(mediaId: string): boolean {
      return settings.publicCoverMediaId === mediaId;
    },
  };
}
