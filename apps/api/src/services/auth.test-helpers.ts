import { randomUUID } from 'node:crypto';
import type { CoupleUsername } from '@nos/shared';
import type {
  AuthRepository,
  SessionWithUser,
  StoredSession,
  StoredUser,
} from './auth.service.js';

export interface InMemoryAuthRepository extends AuthRepository {
  getUsers(): StoredUser[];
  getSessions(): StoredSession[];
}

/**
 * Deterministic in-memory AuthRepository for unit, route, and CLI tests.
 * Shares the exact same persistence contract as createPgAuthRepository.
 */
export function createInMemoryAuthRepository(): InMemoryAuthRepository {
  const usersByUsername = new Map<string, StoredUser>();
  const usersById = new Map<string, StoredUser>();
  const sessionsByTokenHash = new Map<string, StoredSession>();

  return {
    async findUserByUsername(username: string): Promise<StoredUser | null> {
      const user = usersByUsername.get(username);
      return user ? { ...user } : null;
    },

    async createUserIfAbsent(input: {
      username: CoupleUsername;
      displayName: string;
      passwordHash: string;
    }): Promise<boolean> {
      if (usersByUsername.has(input.username)) {
        return false;
      }
      const user: StoredUser = {
        id: randomUUID(),
        username: input.username,
        displayName: input.displayName,
        passwordHash: input.passwordHash,
      };
      usersByUsername.set(user.username, user);
      usersById.set(user.id, user);
      return true;
    },

    async createSession(input: {
      userId: string;
      tokenHash: string;
      expiresAt: Date;
    }): Promise<StoredSession> {
      const session: StoredSession = {
        id: randomUUID(),
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: new Date(input.expiresAt.getTime()),
      };
      sessionsByTokenHash.set(session.tokenHash, session);
      return { ...session, expiresAt: new Date(session.expiresAt.getTime()) };
    },

    async findSessionByTokenHash(
      tokenHash: string,
    ): Promise<SessionWithUser | null> {
      const session = sessionsByTokenHash.get(tokenHash);
      if (!session) {
        return null;
      }
      const user = usersById.get(session.userId);
      if (!user) {
        return null;
      }
      return {
        session: {
          ...session,
          expiresAt: new Date(session.expiresAt.getTime()),
        },
        user: { ...user },
      };
    },

    async updateSessionExpiry(sessionId: string, expiresAt: Date): Promise<void> {
      for (const session of sessionsByTokenHash.values()) {
        if (session.id === sessionId) {
          session.expiresAt = new Date(expiresAt.getTime());
          return;
        }
      }
    },

    async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
      sessionsByTokenHash.delete(tokenHash);
    },

    async deleteAllSessionsForUser(userId: string): Promise<void> {
      for (const [tokenHash, session] of sessionsByTokenHash.entries()) {
        if (session.userId === userId) {
          sessionsByTokenHash.delete(tokenHash);
        }
      }
    },

    async deleteExpiredSessions(now: Date): Promise<number> {
      const cutoffMs = now.getTime();
      let deleted = 0;
      for (const [tokenHash, session] of sessionsByTokenHash.entries()) {
        if (session.expiresAt.getTime() <= cutoffMs) {
          sessionsByTokenHash.delete(tokenHash);
          deleted += 1;
        }
      }
      return deleted;
    },

    async resetPasswordAndRevokeSessions(
      username: CoupleUsername,
      passwordHash: string,
    ): Promise<boolean> {
      const user = usersByUsername.get(username);
      if (!user) {
        return false;
      }
      user.passwordHash = passwordHash;
      for (const [tokenHash, session] of sessionsByTokenHash.entries()) {
        if (session.userId === user.id) {
          sessionsByTokenHash.delete(tokenHash);
        }
      }
      return true;
    },

    getUsers(): StoredUser[] {
      return [...usersByUsername.values()].map((user) => ({ ...user }));
    },

    getSessions(): StoredSession[] {
      return [...sessionsByTokenHash.values()].map((session) => ({
        ...session,
        expiresAt: new Date(session.expiresAt.getTime()),
      }));
    },
  };
}
