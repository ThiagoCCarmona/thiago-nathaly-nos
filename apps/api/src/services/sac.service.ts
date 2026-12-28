import {
  canComplainantTransitionSacStatus,
  usernameSchema,
  type AuthUser,
  type CoupleUsername,
  type CreateSacMessageInput,
  type CreateSacTicketInput,
  type RequestSacAiReplyInput,
  type SacCategory,
  type SacCategorySummary,
  type SacMessageDto,
  type SacStatus,
  type SacStatusHistoryDto,
  type SacTicketDetailDto,
  type SacTicketDto,
  type SacTriageRequest,
  type SacTriageResponseDto,
  type SacTriageTurn,
  type UpdateSacStatusInput,
} from '@nos/shared';
import { and, asc, desc, eq, like, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '../db/client.js';
import {
  sacMessages,
  sacStatusHistory,
  sacTickets,
  users,
} from '../db/schema.js';
import type { GeminiService } from './gemini.service.js';
import { isUuid } from './media.service.js';
import type { NotifyPartnerInput, PushService } from './push.service.js';

/** PostgreSQL advisory lock key serializing SAC-YYYY-NNNN protocol generation. */
export const SAC_PROTOCOL_LOCK_ID = 743001;

export const SAC_DEEP_LINK = '/app/hub/sac';

const SAC_CATEGORY_LABELS: Record<SacCategory, string> = {
  atencao_carinho: 'Atenção e carinho',
  comunicacao: 'Comunicação',
  pontualidade: 'Pontualidade',
  ciumes: 'Ciúmes',
  combinados: 'Combinados',
  outro: 'Outro',
};

const SAC_STATUS_LABELS: Record<SacStatus, string> = {
  ABERTA: 'Aberta',
  RESPONDIDA: 'Respondida',
  RESOLVIDA: 'Resolvida',
  AINDA_PRECISA_MELHORAR: 'Ainda precisa melhorar',
  CANCELADA: 'Cancelada',
};

const OPEN_STATUSES = new Set<SacStatus>([
  'ABERTA',
  'RESPONDIDA',
  'AINDA_PRECISA_MELHORAR',
]);

const TERMINAL_STATUSES = new Set<SacStatus>(['RESOLVIDA', 'CANCELADA']);

/** Raised when a SAC request violates domain validation or status rules (HTTP 400). */
export class SacValidationError extends Error {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'SacValidationError';
  }
}

/** Raised when a caller violates complainant/respondent SAC role boundaries (HTTP 403). */
export class SacForbiddenError extends Error {
  readonly statusCode = 403;

  constructor(message: string) {
    super(message);
    this.name = 'SacForbiddenError';
  }
}

/** Raised when a SAC ticket does not exist or is inaccessible (HTTP 404). */
export class SacNotFoundError extends Error {
  readonly statusCode = 404;

  constructor(message = 'Protocolo SAC não encontrado') {
    super(message);
    this.name = 'SacNotFoundError';
  }
}

export type SacTicketView = 'mine_opened' | 'my_improvements' | 'all';

export interface SacUserSummary {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface ListSacTicketsFilter {
  view: SacTicketView;
  status?: SacStatus;
}

export interface CreateSacTicketRecordInput {
  year: number;
  complainantId: string;
  respondentId: string;
  category: CreateSacTicketInput['category'];
  severity: CreateSacTicketInput['severity'];
  summary: string;
  details: string;
  expectedResolution: string;
  incidentDate: string | null;
  rawTranscript: SacTriageTurn[];
  timestamp: Date;
}

export interface AddSacMessageRecordInput {
  ticketId: string;
  senderId: string;
  body: string;
  aiAssisted: boolean;
  timestamp: Date;
}

export interface AddSacMessageRecordResult {
  message: SacMessageDto;
  ticket: SacTicketDto;
  autoTransitionedToResponded: boolean;
}

export interface UpdateSacStatusRecordInput {
  ticketId: string;
  actorUserId: string;
  toStatus: UpdateSacStatusInput['toStatus'];
  note: string | null;
  timestamp: Date;
}

export interface UpdateSacStatusRecordResult {
  detail: SacTicketDetailDto;
  previousStatus: SacStatus;
}

export interface SacRepository {
  findPartnerUser(viewerUserId: string): Promise<SacUserSummary | null>;
  createTicket(input: CreateSacTicketRecordInput): Promise<SacTicketDetailDto>;
  listTickets(
    viewerUserId: string,
    filter: ListSacTicketsFilter,
  ): Promise<SacTicketDto[]>;
  listImprovementSummary(respondentUserId: string): Promise<SacCategorySummary[]>;
  findTicketById(
    ticketId: string,
    viewerUserId: string,
  ): Promise<SacTicketDto | null>;
  findTicketDetailById(
    ticketId: string,
    viewerUserId: string,
  ): Promise<SacTicketDetailDto | null>;
  addMessage(
    input: AddSacMessageRecordInput,
  ): Promise<AddSacMessageRecordResult | null>;
  updateStatus(
    input: UpdateSacStatusRecordInput,
  ): Promise<UpdateSacStatusRecordResult | null>;
}

export interface SacLogger {
  warn(message: string, meta?: Record<string, unknown>): void;
}

export interface SacServiceDependencies {
  geminiService: Pick<
    GeminiService,
    'runSacTriageTurn' | 'generateSacReplyDrafts'
  >;
  pushService: Pick<PushService, 'notifyPartner'>;
  now?: () => Date;
  logger?: SacLogger;
}

export interface ListSacTicketsResult {
  tickets: SacTicketDto[];
  improvementSummary: SacCategorySummary[];
}

export interface AddSacMessageResult {
  message: SacMessageDto;
  ticket: SacTicketDto;
}

export interface SacService {
  runTriage(
    viewerUser: AuthUser,
    input: SacTriageRequest,
  ): Promise<SacTriageResponseDto>;
  createTicket(
    complainant: AuthUser,
    input: CreateSacTicketInput,
  ): Promise<SacTicketDetailDto>;
  listTickets(
    viewerUserId: string,
    filter: ListSacTicketsFilter,
  ): Promise<ListSacTicketsResult>;
  getTicketDetail(
    ticketId: string,
    viewerUserId: string,
  ): Promise<SacTicketDetailDto | null>;
  addMessage(
    ticketId: string,
    sender: AuthUser,
    input: CreateSacMessageInput,
  ): Promise<AddSacMessageResult | null>;
  generateAiReply(
    ticketId: string,
    viewerUser: AuthUser,
    input: RequestSacAiReplyInput,
  ): Promise<{ drafts: string[] }>;
  updateStatus(
    ticketId: string,
    actor: AuthUser,
    input: UpdateSacStatusInput,
  ): Promise<SacTicketDetailDto | null>;
}

export function formatSacProtocolCode(year: number, sequence: number): string {
  return `SAC-${year}-${String(sequence).padStart(4, '0')}`;
}

export function parseSacProtocolSequence(
  protocolCode: string,
  year: number,
): number | null {
  const match = new RegExp(`^SAC-${year}-([0-9]+)$`).exec(protocolCode);
  if (!match?.[1]) {
    return null;
  }
  const value = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function isSacTerminalStatus(status: SacStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function isSacOpenStatus(status: SacStatus): boolean {
  return OPEN_STATUSES.has(status);
}

export function isSacAutoRespondTransition(
  senderId: string,
  respondentId: string,
  currentStatus: SacStatus,
): boolean {
  return (
    senderId === respondentId &&
    (currentStatus === 'ABERTA' || currentStatus === 'AINDA_PRECISA_MELHORAR')
  );
}

export function sortSacImprovementSummary(
  items: SacCategorySummary[],
): SacCategorySummary[] {
  return items.sort(
    (a, b) =>
      b.total - a.total ||
      b.openCount - a.openCount ||
      a.category.localeCompare(b.category),
  );
}

export function buildSacImprovementSummary(
  tickets: readonly Pick<SacTicketDto, 'category' | 'status'>[],
): SacCategorySummary[] {
  const byCategory = new Map<SacCategory, SacCategorySummary>();
  for (const ticket of tickets) {
    let bucket = byCategory.get(ticket.category);
    if (!bucket) {
      bucket = {
        category: ticket.category,
        total: 0,
        openCount: 0,
        resolvedCount: 0,
      };
      byCategory.set(ticket.category, bucket);
    }
    bucket.total += 1;
    if (isSacOpenStatus(ticket.status)) {
      bucket.openCount += 1;
    } else if (ticket.status === 'RESOLVIDA') {
      bucket.resolvedCount += 1;
    }
  }
  return sortSacImprovementSummary([...byCategory.values()]);
}

function participantFilter(viewerUserId: string): SQL | undefined {
  return or(
    eq(sacTickets.complainantId, viewerUserId),
    eq(sacTickets.respondentId, viewerUserId),
  );
}

function normalizeOptionalNote(note: string | null | undefined): string | null {
  if (typeof note !== 'string') {
    return null;
  }
  const trimmed = note.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * PostgreSQL-backed SacRepository powered by Drizzle ORM.
 * Uses advisory lock `743001` for atomic `SAC-YYYY-NNNN` protocol generation
 * and `FOR UPDATE` row locks for concurrent replies and status transitions.
 */
export function createPgSacRepository(db: AppDatabase): SacRepository {
  const complainantUsers = alias(users, 'sac_complainant');
  const respondentUsers = alias(users, 'sac_respondent');
  const senderUsers = alias(users, 'sac_message_sender');
  const changedByUsers = alias(users, 'sac_history_actor');

  const ticketSelectColumns = {
    id: sacTickets.id,
    protocolCode: sacTickets.protocolCode,
    complainantId: sacTickets.complainantId,
    complainantUsername: complainantUsers.username,
    complainantDisplayName: complainantUsers.displayName,
    respondentId: sacTickets.respondentId,
    respondentUsername: respondentUsers.username,
    respondentDisplayName: respondentUsers.displayName,
    category: sacTickets.category,
    severity: sacTickets.severity,
    summary: sacTickets.summary,
    details: sacTickets.details,
    expectedResolution: sacTickets.expectedResolution,
    incidentDate: sacTickets.incidentDate,
    status: sacTickets.status,
    createdAt: sacTickets.createdAt,
    updatedAt: sacTickets.updatedAt,
  };

  const mapTicketRow = (row: {
    id: string;
    protocolCode: string;
    complainantId: string;
    complainantUsername: string;
    complainantDisplayName: string;
    respondentId: string;
    respondentUsername: string;
    respondentDisplayName: string;
    category: SacCategory;
    severity: SacTicketDto['severity'];
    summary: string;
    details: string;
    expectedResolution: string;
    incidentDate: string | null;
    status: SacStatus;
    createdAt: Date;
    updatedAt: Date;
  }): SacTicketDto => ({
    id: row.id,
    protocolCode: row.protocolCode,
    complainantId: row.complainantId,
    complainantUsername: usernameSchema.parse(row.complainantUsername),
    complainantDisplayName: row.complainantDisplayName,
    respondentId: row.respondentId,
    respondentUsername: usernameSchema.parse(row.respondentUsername),
    respondentDisplayName: row.respondentDisplayName,
    category: row.category,
    severity: row.severity,
    summary: row.summary,
    details: row.details,
    expectedResolution: row.expectedResolution,
    incidentDate: row.incidentDate,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });

  const findTicketJoined = async (
    executor: Pick<AppDatabase, 'select'>,
    whereClause: SQL | undefined,
  ): Promise<SacTicketDto | null> => {
    const [row] = await executor
      .select(ticketSelectColumns)
      .from(sacTickets)
      .innerJoin(
        complainantUsers,
        eq(sacTickets.complainantId, complainantUsers.id),
      )
      .innerJoin(
        respondentUsers,
        eq(sacTickets.respondentId, respondentUsers.id),
      )
      .where(whereClause)
      .limit(1);
    return row ? mapTicketRow(row) : null;
  };

  const listMessagesForTicket = async (
    executor: Pick<AppDatabase, 'select'>,
    ticketId: string,
  ): Promise<SacMessageDto[]> => {
    const rows = await executor
      .select({
        id: sacMessages.id,
        ticketId: sacMessages.ticketId,
        senderId: sacMessages.senderId,
        senderUsername: senderUsers.username,
        senderDisplayName: senderUsers.displayName,
        body: sacMessages.body,
        aiAssisted: sacMessages.aiAssisted,
        createdAt: sacMessages.createdAt,
      })
      .from(sacMessages)
      .innerJoin(senderUsers, eq(sacMessages.senderId, senderUsers.id))
      .where(eq(sacMessages.ticketId, ticketId))
      .orderBy(asc(sacMessages.createdAt), asc(sacMessages.id));

    return rows.map((row) => ({
      id: row.id,
      ticketId: row.ticketId,
      senderId: row.senderId,
      senderUsername: usernameSchema.parse(row.senderUsername),
      senderDisplayName: row.senderDisplayName,
      body: row.body,
      aiAssisted: row.aiAssisted,
      createdAt: row.createdAt.toISOString(),
    }));
  };

  const listHistoryForTicket = async (
    executor: Pick<AppDatabase, 'select'>,
    ticketId: string,
  ): Promise<SacStatusHistoryDto[]> => {
    const rows = await executor
      .select({
        id: sacStatusHistory.id,
        ticketId: sacStatusHistory.ticketId,
        fromStatus: sacStatusHistory.fromStatus,
        toStatus: sacStatusHistory.toStatus,
        changedByUserId: sacStatusHistory.changedByUserId,
        changedByUsername: changedByUsers.username,
        note: sacStatusHistory.note,
        createdAt: sacStatusHistory.createdAt,
      })
      .from(sacStatusHistory)
      .innerJoin(
        changedByUsers,
        eq(sacStatusHistory.changedByUserId, changedByUsers.id),
      )
      .where(eq(sacStatusHistory.ticketId, ticketId))
      .orderBy(asc(sacStatusHistory.createdAt), asc(sacStatusHistory.id));

    return rows.map((row) => ({
      id: row.id,
      ticketId: row.ticketId,
      fromStatus: row.fromStatus,
      toStatus: row.toStatus,
      changedByUserId: row.changedByUserId,
      changedByUsername: usernameSchema.parse(row.changedByUsername),
      note: row.note,
      createdAt: row.createdAt.toISOString(),
    }));
  };

  const findMessageJoined = async (
    executor: Pick<AppDatabase, 'select'>,
    messageId: string,
  ): Promise<SacMessageDto | null> => {
    const [row] = await executor
      .select({
        id: sacMessages.id,
        ticketId: sacMessages.ticketId,
        senderId: sacMessages.senderId,
        senderUsername: senderUsers.username,
        senderDisplayName: senderUsers.displayName,
        body: sacMessages.body,
        aiAssisted: sacMessages.aiAssisted,
        createdAt: sacMessages.createdAt,
      })
      .from(sacMessages)
      .innerJoin(senderUsers, eq(sacMessages.senderId, senderUsers.id))
      .where(eq(sacMessages.id, messageId))
      .limit(1);

    if (!row) {
      return null;
    }
    return {
      id: row.id,
      ticketId: row.ticketId,
      senderId: row.senderId,
      senderUsername: usernameSchema.parse(row.senderUsername),
      senderDisplayName: row.senderDisplayName,
      body: row.body,
      aiAssisted: row.aiAssisted,
      createdAt: row.createdAt.toISOString(),
    };
  };

  return {
    async findPartnerUser(
      viewerUserId: string,
    ): Promise<SacUserSummary | null> {
      if (!isUuid(viewerUserId)) {
        return null;
      }
      const [row] = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        })
        .from(users)
        .where(ne(users.id, viewerUserId))
        .orderBy(asc(users.username))
        .limit(1);

      if (!row) {
        return null;
      }
      return {
        id: row.id,
        username: usernameSchema.parse(row.username),
        displayName: row.displayName,
      };
    },

    async createTicket(
      input: CreateSacTicketRecordInput,
    ): Promise<SacTicketDetailDto> {
      return db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${SAC_PROTOCOL_LOCK_ID})`,
        );

        const prefix = `SAC-${input.year}-`;
        const [seqRow] = await tx
          .select({
            maxSeq: sql<number>`COALESCE(MAX(CAST(NULLIF(substring(${sacTickets.protocolCode} FROM '^SAC-[0-9]{4}-([0-9]+)$'), '') AS integer)), 0)::int`,
          })
          .from(sacTickets)
          .where(like(sacTickets.protocolCode, `${prefix}%`));

        const nextSeq = Number(seqRow?.maxSeq ?? 0) + 1;
        const protocolCode = formatSacProtocolCode(input.year, nextSeq);

        const [inserted] = await tx
          .insert(sacTickets)
          .values({
            protocolCode,
            complainantId: input.complainantId,
            respondentId: input.respondentId,
            category: input.category,
            severity: input.severity,
            summary: input.summary,
            details: input.details,
            expectedResolution: input.expectedResolution,
            incidentDate: input.incidentDate,
            status: 'ABERTA',
            rawTranscriptJson: input.rawTranscript,
            createdAt: input.timestamp,
            updatedAt: input.timestamp,
          })
          .returning({ id: sacTickets.id });

        if (!inserted) {
          throw new Error('Failed to create SAC ticket');
        }

        await tx.insert(sacStatusHistory).values({
          ticketId: inserted.id,
          fromStatus: null,
          toStatus: 'ABERTA',
          changedByUserId: input.complainantId,
          note: null,
          createdAt: input.timestamp,
        });

        const ticket = await findTicketJoined(tx, eq(sacTickets.id, inserted.id));
        if (!ticket) {
          throw new Error('Failed to reload created SAC ticket');
        }
        const history = await listHistoryForTicket(tx, inserted.id);
        return {
          ticket,
          messages: [],
          history,
        };
      });
    },

    async listTickets(
      viewerUserId: string,
      filter: ListSacTicketsFilter,
    ): Promise<SacTicketDto[]> {
      const conditions: (SQL | undefined)[] = [participantFilter(viewerUserId)];
      if (filter.view === 'mine_opened') {
        conditions.push(eq(sacTickets.complainantId, viewerUserId));
      } else if (filter.view === 'my_improvements') {
        conditions.push(eq(sacTickets.respondentId, viewerUserId));
      }
      if (filter.status !== undefined) {
        conditions.push(eq(sacTickets.status, filter.status));
      }

      const rows = await db
        .select(ticketSelectColumns)
        .from(sacTickets)
        .innerJoin(
          complainantUsers,
          eq(sacTickets.complainantId, complainantUsers.id),
        )
        .innerJoin(
          respondentUsers,
          eq(sacTickets.respondentId, respondentUsers.id),
        )
        .where(and(...conditions))
        .orderBy(desc(sacTickets.updatedAt), desc(sacTickets.id));

      return rows.map(mapTicketRow);
    },

    async listImprovementSummary(
      respondentUserId: string,
    ): Promise<SacCategorySummary[]> {
      const rows = await db
        .select({
          category: sacTickets.category,
          total: sql<number>`count(*)::int`,
          openCount: sql<number>`count(*) filter (where ${sacTickets.status} in ('ABERTA', 'RESPONDIDA', 'AINDA_PRECISA_MELHORAR'))::int`,
          resolvedCount: sql<number>`count(*) filter (where ${sacTickets.status} = 'RESOLVIDA')::int`,
        })
        .from(sacTickets)
        .where(eq(sacTickets.respondentId, respondentUserId))
        .groupBy(sacTickets.category);

      return sortSacImprovementSummary(
        rows.map((row) => ({
          category: row.category,
          total: Number(row.total),
          openCount: Number(row.openCount),
          resolvedCount: Number(row.resolvedCount),
        })),
      );
    },

    async findTicketById(
      ticketId: string,
      viewerUserId: string,
    ): Promise<SacTicketDto | null> {
      if (!isUuid(ticketId)) {
        return null;
      }
      return findTicketJoined(
        db,
        and(eq(sacTickets.id, ticketId), participantFilter(viewerUserId)),
      );
    },

    async findTicketDetailById(
      ticketId: string,
      viewerUserId: string,
    ): Promise<SacTicketDetailDto | null> {
      if (!isUuid(ticketId)) {
        return null;
      }
      const ticket = await findTicketJoined(
        db,
        and(eq(sacTickets.id, ticketId), participantFilter(viewerUserId)),
      );
      if (!ticket) {
        return null;
      }
      const [messages, history] = await Promise.all([
        listMessagesForTicket(db, ticket.id),
        listHistoryForTicket(db, ticket.id),
      ]);
      return { ticket, messages, history };
    },

    async addMessage(
      input: AddSacMessageRecordInput,
    ): Promise<AddSacMessageRecordResult | null> {
      if (!isUuid(input.ticketId)) {
        return null;
      }

      return db.transaction(async (tx) => {
        const [locked] = await tx
          .select({
            id: sacTickets.id,
            respondentId: sacTickets.respondentId,
            status: sacTickets.status,
          })
          .from(sacTickets)
          .where(
            and(
              eq(sacTickets.id, input.ticketId),
              participantFilter(input.senderId),
            ),
          )
          .for('update');

        if (!locked) {
          return null;
        }

        if (isSacTerminalStatus(locked.status)) {
          throw new SacValidationError(
            'Não é possível enviar mensagens em um protocolo encerrado',
          );
        }

        const [insertedMessage] = await tx
          .insert(sacMessages)
          .values({
            ticketId: locked.id,
            senderId: input.senderId,
            body: input.body,
            aiAssisted: input.aiAssisted,
            createdAt: input.timestamp,
          })
          .returning({ id: sacMessages.id });

        if (!insertedMessage) {
          throw new Error('Failed to create SAC message');
        }

        const autoTransitionedToResponded = isSacAutoRespondTransition(
          input.senderId,
          locked.respondentId,
          locked.status,
        );

        if (autoTransitionedToResponded) {
          await tx
            .update(sacTickets)
            .set({ status: 'RESPONDIDA', updatedAt: input.timestamp })
            .where(eq(sacTickets.id, locked.id));

          await tx.insert(sacStatusHistory).values({
            ticketId: locked.id,
            fromStatus: locked.status,
            toStatus: 'RESPONDIDA',
            changedByUserId: input.senderId,
            note: null,
            createdAt: input.timestamp,
          });
        } else {
          await tx
            .update(sacTickets)
            .set({ updatedAt: input.timestamp })
            .where(eq(sacTickets.id, locked.id));
        }

        const [message, ticket] = await Promise.all([
          findMessageJoined(tx, insertedMessage.id),
          findTicketJoined(tx, eq(sacTickets.id, locked.id)),
        ]);

        if (!message || !ticket) {
          throw new Error('Failed to reload SAC message or ticket');
        }

        return {
          message,
          ticket,
          autoTransitionedToResponded,
        };
      });
    },

    async updateStatus(
      input: UpdateSacStatusRecordInput,
    ): Promise<UpdateSacStatusRecordResult | null> {
      if (!isUuid(input.ticketId)) {
        return null;
      }

      return db.transaction(async (tx) => {
        const [locked] = await tx
          .select({
            id: sacTickets.id,
            complainantId: sacTickets.complainantId,
            status: sacTickets.status,
          })
          .from(sacTickets)
          .where(
            and(
              eq(sacTickets.id, input.ticketId),
              participantFilter(input.actorUserId),
            ),
          )
          .for('update');

        if (!locked) {
          return null;
        }

        if (locked.complainantId !== input.actorUserId) {
          throw new SacForbiddenError(
            'Apenas quem abriu a reclamação pode alterar o status',
          );
        }

        if (!canComplainantTransitionSacStatus(locked.status, input.toStatus)) {
          throw new SacValidationError(
            `Transição de status inválida: ${locked.status} -> ${input.toStatus}`,
          );
        }

        await tx
          .update(sacTickets)
          .set({ status: input.toStatus, updatedAt: input.timestamp })
          .where(eq(sacTickets.id, locked.id));

        await tx.insert(sacStatusHistory).values({
          ticketId: locked.id,
          fromStatus: locked.status,
          toStatus: input.toStatus,
          changedByUserId: input.actorUserId,
          note: input.note,
          createdAt: input.timestamp,
        });

        const [ticket, messages, history] = await Promise.all([
          findTicketJoined(tx, eq(sacTickets.id, locked.id)),
          listMessagesForTicket(tx, locked.id),
          listHistoryForTicket(tx, locked.id),
        ]);

        if (!ticket) {
          throw new Error('Failed to reload updated SAC ticket');
        }

        return {
          detail: { ticket, messages, history },
          previousStatus: locked.status,
        };
      });
    },
  };
}

/**
 * Creates the SAC do Casal service coordinating Gemini triage & reply drafts,
 * atomic sequential protocol issuance, role-guarded status transitions,
 * improvement-area summaries, and failure-isolated partner push alerts.
 */
export function createSacService(
  repo: SacRepository,
  deps: SacServiceDependencies,
): SacService {
  const now = deps.now ?? (() => new Date());

  const notifySafely = async (input: NotifyPartnerInput): Promise<void> => {
    try {
      await deps.pushService.notifyPartner(input);
    } catch (err: unknown) {
      deps.logger?.warn('Failed to send SAC push notification', {
        category: input.category,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return {
    async runTriage(
      viewerUser: AuthUser,
      input: SacTriageRequest,
    ): Promise<SacTriageResponseDto> {
      const partner = await repo.findPartnerUser(viewerUser.id);
      if (!partner) {
        throw new SacValidationError(
          'Parceiro não encontrado para iniciar a triagem do SAC',
        );
      }
      const todayIsoDate = now().toISOString().slice(0, 10);
      return deps.geminiService.runSacTriageTurn({
        complainantDisplayName: viewerUser.displayName,
        respondentDisplayName: partner.displayName,
        turns: input.turns,
        todayIsoDate,
      });
    },

    async createTicket(
      complainant: AuthUser,
      input: CreateSacTicketInput,
    ): Promise<SacTicketDetailDto> {
      const partner = await repo.findPartnerUser(complainant.id);
      if (!partner) {
        throw new SacValidationError(
          'Parceiro não encontrado para registrar a reclamação',
        );
      }

      const timestamp = new Date(now().getTime());
      const detail = await repo.createTicket({
        year: timestamp.getUTCFullYear(),
        complainantId: complainant.id,
        respondentId: partner.id,
        category: input.category,
        severity: input.severity,
        summary: input.summary,
        details: input.details,
        expectedResolution: input.expectedResolution,
        incidentDate: input.incidentDate ?? null,
        rawTranscript: input.rawTranscript,
        timestamp,
      });

      await notifySafely({
        senderId: complainant.id,
        recipientId: partner.id,
        title: `SAC do Casal · ${detail.ticket.protocolCode}`,
        body: `${complainant.displayName} registrou um protocolo (${SAC_CATEGORY_LABELS[detail.ticket.category]}): ${detail.ticket.summary}`,
        category: 'sac_ticket_opened',
        deepLink: SAC_DEEP_LINK,
      });

      return detail;
    },

    async listTickets(
      viewerUserId: string,
      filter: ListSacTicketsFilter,
    ): Promise<ListSacTicketsResult> {
      const [tickets, improvementSummary] = await Promise.all([
        repo.listTickets(viewerUserId, filter),
        repo.listImprovementSummary(viewerUserId),
      ]);
      return { tickets, improvementSummary };
    },

    async getTicketDetail(
      ticketId: string,
      viewerUserId: string,
    ): Promise<SacTicketDetailDto | null> {
      if (!isUuid(ticketId)) {
        return null;
      }
      return repo.findTicketDetailById(ticketId, viewerUserId);
    },

    async addMessage(
      ticketId: string,
      sender: AuthUser,
      input: CreateSacMessageInput,
    ): Promise<AddSacMessageResult | null> {
      if (!isUuid(ticketId)) {
        return null;
      }

      const result = await repo.addMessage({
        ticketId,
        senderId: sender.id,
        body: input.body,
        aiAssisted: input.aiAssisted,
        timestamp: new Date(now().getTime()),
      });
      if (!result) {
        return null;
      }

      const recipientId =
        sender.id === result.ticket.complainantId
          ? result.ticket.respondentId
          : result.ticket.complainantId;

      const title = result.autoTransitionedToResponded
        ? `Resposta no ${result.ticket.protocolCode}`
        : `Nova mensagem no ${result.ticket.protocolCode}`;
      const body = result.autoTransitionedToResponded
        ? `${sender.displayName} respondeu ao protocolo "${result.ticket.summary}".`
        : `${sender.displayName} enviou uma mensagem no protocolo "${result.ticket.summary}".`;

      await notifySafely({
        senderId: sender.id,
        recipientId,
        title,
        body,
        category: result.autoTransitionedToResponded
          ? 'sac_ticket_replied'
          : 'sac_ticket_message',
        deepLink: SAC_DEEP_LINK,
      });

      return {
        message: result.message,
        ticket: result.ticket,
      };
    },

    async generateAiReply(
      ticketId: string,
      viewerUser: AuthUser,
      input: RequestSacAiReplyInput,
    ): Promise<{ drafts: string[] }> {
      if (!isUuid(ticketId)) {
        throw new SacNotFoundError();
      }
      const ticket = await repo.findTicketById(ticketId, viewerUser.id);
      if (!ticket) {
        throw new SacNotFoundError();
      }
      if (ticket.respondentId !== viewerUser.id) {
        throw new SacForbiddenError(
          'Apenas a parte reclamada pode usar resposta assistida por IA',
        );
      }
      if (isSacTerminalStatus(ticket.status)) {
        throw new SacValidationError(
          'Não é possível gerar resposta para um protocolo encerrado',
        );
      }

      const drafts = await deps.geminiService.generateSacReplyDrafts({
        respondentDisplayName: ticket.respondentDisplayName,
        complainantDisplayName: ticket.complainantDisplayName,
        ticket: {
          protocolCode: ticket.protocolCode,
          category: ticket.category,
          severity: ticket.severity,
          summary: ticket.summary,
          details: ticket.details,
          expectedResolution: ticket.expectedResolution,
        },
        tone: input.tone,
      });

      return { drafts };
    },

    async updateStatus(
      ticketId: string,
      actor: AuthUser,
      input: UpdateSacStatusInput,
    ): Promise<SacTicketDetailDto | null> {
      if (!isUuid(ticketId)) {
        return null;
      }

      const normalizedNote = normalizeOptionalNote(input.note);
      const result = await repo.updateStatus({
        ticketId,
        actorUserId: actor.id,
        toStatus: input.toStatus,
        note: normalizedNote,
        timestamp: new Date(now().getTime()),
      });
      if (!result) {
        return null;
      }

      await notifySafely({
        senderId: actor.id,
        recipientId: result.detail.ticket.respondentId,
        title: `Status atualizado · ${result.detail.ticket.protocolCode}`,
        body: `${actor.displayName} alterou o protocolo "${result.detail.ticket.summary}" para ${SAC_STATUS_LABELS[input.toStatus]}.`,
        category: 'sac_status_updated',
        deepLink: SAC_DEEP_LINK,
      });

      return result.detail;
    },
  };
}
