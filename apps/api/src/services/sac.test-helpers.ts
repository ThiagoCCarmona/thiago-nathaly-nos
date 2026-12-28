import { randomUUID } from 'node:crypto';
import {
  canComplainantTransitionSacStatus,
  type SacCategorySummary,
  type SacMessageDto,
  type SacStatus,
  type SacStatusHistoryDto,
  type SacTicketDetailDto,
  type SacTicketDto,
  type SacTriageTurn,
} from '@nos/shared';
import type { StoredUser } from './auth.service.js';
import { isUuid } from './media.service.js';
import {
  SacForbiddenError,
  SacValidationError,
  buildSacImprovementSummary,
  formatSacProtocolCode,
  isSacAutoRespondTransition,
  isSacTerminalStatus,
  parseSacProtocolSequence,
  type AddSacMessageRecordInput,
  type AddSacMessageRecordResult,
  type CreateSacTicketRecordInput,
  type ListSacTicketsFilter,
  type SacRepository,
  type SacUserSummary,
  type UpdateSacStatusRecordInput,
  type UpdateSacStatusRecordResult,
} from './sac.service.js';

export interface InMemorySacRepositoryOptions {
  getUsers: () => StoredUser[];
  now?: () => Date;
}

interface StoredSacTicket {
  id: string;
  protocolCode: string;
  complainantId: string;
  respondentId: string;
  category: SacTicketDto['category'];
  severity: SacTicketDto['severity'];
  summary: string;
  details: string;
  expectedResolution: string;
  incidentDate: string | null;
  status: SacStatus;
  rawTranscript: SacTriageTurn[];
  createdAt: Date;
  updatedAt: Date;
}

interface StoredSacMessage {
  id: string;
  ticketId: string;
  senderId: string;
  body: string;
  aiAssisted: boolean;
  createdAt: Date;
}

interface StoredSacStatusHistory {
  id: string;
  ticketId: string;
  fromStatus: SacStatus | null;
  toStatus: SacStatus;
  changedByUserId: string;
  note: string | null;
  createdAt: Date;
}

/**
 * Deterministic in-memory SacRepository mirroring PostgreSQL advisory-locked
 * `SAC-YYYY-NNNN` protocol generation, `FOR UPDATE` per-ticket serialization,
 * status transition invariants, and improvement-area aggregation.
 */
export function createInMemorySacRepository(
  opts: InMemorySacRepositoryOptions,
): SacRepository {
  const ticketsById = new Map<string, StoredSacTicket>();
  const messagesByTicketId = new Map<string, StoredSacMessage[]>();
  const historyByTicketId = new Map<string, StoredSacStatusHistory[]>();

  let protocolLock: Promise<void> = Promise.resolve();
  const ticketLocks = new Map<string, Promise<void>>();

  const withProtocolLock = async <T>(fn: () => Promise<T>): Promise<T> => {
    const prev = protocolLock;
    let release!: () => void;
    protocolLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  };

  const withTicketLock = async <T>(
    ticketId: string,
    fn: () => Promise<T>,
  ): Promise<T> => {
    const prev = ticketLocks.get(ticketId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    ticketLocks.set(ticketId, current);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (ticketLocks.get(ticketId) === current) {
        ticketLocks.delete(ticketId);
      }
    }
  };

  const findUserById = (userId: string): StoredUser | null =>
    opts.getUsers().find((user) => user.id === userId) ?? null;

  const isParticipant = (ticket: StoredSacTicket, userId: string): boolean =>
    ticket.complainantId === userId || ticket.respondentId === userId;

  const toTicketDto = (record: StoredSacTicket): SacTicketDto => {
    const complainant = findUserById(record.complainantId);
    const respondent = findUserById(record.respondentId);
    if (!complainant || !respondent) {
      throw new Error('SAC ticket user reference not found');
    }
    return {
      id: record.id,
      protocolCode: record.protocolCode,
      complainantId: complainant.id,
      complainantUsername: complainant.username,
      complainantDisplayName: complainant.displayName,
      respondentId: respondent.id,
      respondentUsername: respondent.username,
      respondentDisplayName: respondent.displayName,
      category: record.category,
      severity: record.severity,
      summary: record.summary,
      details: record.details,
      expectedResolution: record.expectedResolution,
      incidentDate: record.incidentDate,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  };

  const toMessageDto = (record: StoredSacMessage): SacMessageDto => {
    const sender = findUserById(record.senderId);
    if (!sender) {
      throw new Error('SAC message sender not found');
    }
    return {
      id: record.id,
      ticketId: record.ticketId,
      senderId: sender.id,
      senderUsername: sender.username,
      senderDisplayName: sender.displayName,
      body: record.body,
      aiAssisted: record.aiAssisted,
      createdAt: record.createdAt.toISOString(),
    };
  };

  const toHistoryDto = (
    record: StoredSacStatusHistory,
  ): SacStatusHistoryDto => {
    const actor = findUserById(record.changedByUserId);
    if (!actor) {
      throw new Error('SAC history actor not found');
    }
    return {
      id: record.id,
      ticketId: record.ticketId,
      fromStatus: record.fromStatus,
      toStatus: record.toStatus,
      changedByUserId: actor.id,
      changedByUsername: actor.username,
      note: record.note,
      createdAt: record.createdAt.toISOString(),
    };
  };

  const buildDetail = (record: StoredSacTicket): SacTicketDetailDto => {
    const messages = (messagesByTicketId.get(record.id) ?? [])
      .slice()
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.id.localeCompare(b.id),
      )
      .map(toMessageDto);
    const history = (historyByTicketId.get(record.id) ?? [])
      .slice()
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.id.localeCompare(b.id),
      )
      .map(toHistoryDto);

    return {
      ticket: toTicketDto(record),
      messages,
      history,
    };
  };

  return {
    async findPartnerUser(
      viewerUserId: string,
    ): Promise<SacUserSummary | null> {
      if (!isUuid(viewerUserId)) {
        return null;
      }
      const partner = opts
        .getUsers()
        .filter((u) => u.id !== viewerUserId)
        .sort((a, b) => a.username.localeCompare(b.username))[0];
      if (!partner) {
        return null;
      }
      return {
        id: partner.id,
        username: partner.username,
        displayName: partner.displayName,
      };
    },

    async createTicket(
      input: CreateSacTicketRecordInput,
    ): Promise<SacTicketDetailDto> {
      return withProtocolLock(async () => {
        // Yield once to emulate DB transaction interleaving under parallel calls.
        await Promise.resolve();

        let maxSeq = 0;
        for (const existing of ticketsById.values()) {
          const parsed = parseSacProtocolSequence(
            existing.protocolCode,
            input.year,
          );
          if (parsed !== null && parsed > maxSeq) {
            maxSeq = parsed;
          }
        }
        const protocolCode = formatSacProtocolCode(input.year, maxSeq + 1);
        const ticketId = randomUUID();

        const ticket: StoredSacTicket = {
          id: ticketId,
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
          rawTranscript: input.rawTranscript.map((turn) => ({ ...turn })),
          createdAt: new Date(input.timestamp.getTime()),
          updatedAt: new Date(input.timestamp.getTime()),
        };
        ticketsById.set(ticketId, ticket);
        messagesByTicketId.set(ticketId, []);
        historyByTicketId.set(ticketId, [
          {
            id: randomUUID(),
            ticketId,
            fromStatus: null,
            toStatus: 'ABERTA',
            changedByUserId: input.complainantId,
            note: null,
            createdAt: new Date(input.timestamp.getTime()),
          },
        ]);

        return buildDetail(ticket);
      });
    },

    async listTickets(
      viewerUserId: string,
      filter: ListSacTicketsFilter,
    ): Promise<SacTicketDto[]> {
      const matches: StoredSacTicket[] = [];
      for (const ticket of ticketsById.values()) {
        if (!isParticipant(ticket, viewerUserId)) continue;
        if (
          filter.view === 'mine_opened' &&
          ticket.complainantId !== viewerUserId
        ) {
          continue;
        }
        if (
          filter.view === 'my_improvements' &&
          ticket.respondentId !== viewerUserId
        ) {
          continue;
        }
        if (filter.status !== undefined && ticket.status !== filter.status) {
          continue;
        }
        matches.push(ticket);
      }

      matches.sort(
        (a, b) =>
          b.updatedAt.getTime() - a.updatedAt.getTime() ||
          b.id.localeCompare(a.id),
      );
      return matches.map(toTicketDto);
    },

    async listImprovementSummary(
      respondentUserId: string,
    ): Promise<SacCategorySummary[]> {
      const received: Pick<SacTicketDto, 'category' | 'status'>[] = [];
      for (const ticket of ticketsById.values()) {
        if (ticket.respondentId === respondentUserId) {
          received.push({
            category: ticket.category,
            status: ticket.status,
          });
        }
      }
      return buildSacImprovementSummary(received);
    },

    async findTicketById(
      ticketId: string,
      viewerUserId: string,
    ): Promise<SacTicketDto | null> {
      if (!isUuid(ticketId)) {
        return null;
      }
      const ticket = ticketsById.get(ticketId);
      if (!ticket || !isParticipant(ticket, viewerUserId)) {
        return null;
      }
      return toTicketDto(ticket);
    },

    async findTicketDetailById(
      ticketId: string,
      viewerUserId: string,
    ): Promise<SacTicketDetailDto | null> {
      if (!isUuid(ticketId)) {
        return null;
      }
      const ticket = ticketsById.get(ticketId);
      if (!ticket || !isParticipant(ticket, viewerUserId)) {
        return null;
      }
      return buildDetail(ticket);
    },

    async addMessage(
      input: AddSacMessageRecordInput,
    ): Promise<AddSacMessageRecordResult | null> {
      if (!isUuid(input.ticketId)) {
        return null;
      }

      return withTicketLock(input.ticketId, async () => {
        const ticket = ticketsById.get(input.ticketId);
        if (!ticket || !isParticipant(ticket, input.senderId)) {
          return null;
        }
        if (isSacTerminalStatus(ticket.status)) {
          throw new SacValidationError(
            'Não é possível enviar mensagens em um protocolo encerrado',
          );
        }

        const storedMessage: StoredSacMessage = {
          id: randomUUID(),
          ticketId: ticket.id,
          senderId: input.senderId,
          body: input.body,
          aiAssisted: input.aiAssisted,
          createdAt: new Date(input.timestamp.getTime()),
        };
        const ticketMessages = messagesByTicketId.get(ticket.id) ?? [];
        ticketMessages.push(storedMessage);
        messagesByTicketId.set(ticket.id, ticketMessages);

        const autoTransitionedToResponded = isSacAutoRespondTransition(
          input.senderId,
          ticket.respondentId,
          ticket.status,
        );

        if (autoTransitionedToResponded) {
          const previousStatus = ticket.status;
          ticket.status = 'RESPONDIDA';
          const ticketHistory = historyByTicketId.get(ticket.id) ?? [];
          ticketHistory.push({
            id: randomUUID(),
            ticketId: ticket.id,
            fromStatus: previousStatus,
            toStatus: 'RESPONDIDA',
            changedByUserId: input.senderId,
            note: null,
            createdAt: new Date(input.timestamp.getTime()),
          });
          historyByTicketId.set(ticket.id, ticketHistory);
        }

        ticket.updatedAt = new Date(input.timestamp.getTime());

        return {
          message: toMessageDto(storedMessage),
          ticket: toTicketDto(ticket),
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

      return withTicketLock(input.ticketId, async () => {
        const ticket = ticketsById.get(input.ticketId);
        if (!ticket || !isParticipant(ticket, input.actorUserId)) {
          return null;
        }
        if (ticket.complainantId !== input.actorUserId) {
          throw new SacForbiddenError(
            'Apenas quem abriu a reclamação pode alterar o status',
          );
        }
        if (!canComplainantTransitionSacStatus(ticket.status, input.toStatus)) {
          throw new SacValidationError(
            `Transição de status inválida: ${ticket.status} -> ${input.toStatus}`,
          );
        }

        const previousStatus = ticket.status;
        ticket.status = input.toStatus;
        ticket.updatedAt = new Date(input.timestamp.getTime());

        const ticketHistory = historyByTicketId.get(ticket.id) ?? [];
        ticketHistory.push({
          id: randomUUID(),
          ticketId: ticket.id,
          fromStatus: previousStatus,
          toStatus: input.toStatus,
          changedByUserId: input.actorUserId,
          note: input.note,
          createdAt: new Date(input.timestamp.getTime()),
        });
        historyByTicketId.set(ticket.id, ticketHistory);

        return {
          detail: buildDetail(ticket),
          previousStatus,
        };
      });
    },
  };
}
