import { randomBytes } from 'node:crypto';
import {
  COUPLE_USERNAMES,
  usernameSchema,
  type AuthUser,
  type CoupleUsername,
} from '@nos/shared';
import { eq, lte } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { sessions, users } from '../db/schema.js';
import * as cryptoLib from '../lib/crypto.js';

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;
export const SESSION_RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE_NAME = 'nos_session';
export const INVALID_CREDENTIALS_MESSAGE = 'Usuário ou senha inválidos';

const COUPLE_DISPLAY_NAMES: Record<CoupleUsername, string> = {
  thiago: 'Thiago',
  nathaly: 'Nathaly',
};

/**
 * Valid-format dummy scrypt hash (16-byte salt, 64-byte key) generated once per process.
 * Running verifyPassword against it for nonexistent usernames pays the exact same scrypt
 * and timingSafeEqual cost as a real password check without startup hashing overhead.
 */
const DUMMY_PASSWORD_HASH = `scrypt$${randomBytes(16).toString('hex')}$${randomBytes(64).toString('hex')}`;

export interface StoredUser {
  id: string;
  username: CoupleUsername;
  displayName: string;
  passwordHash: string;
}

export interface StoredSession {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface SessionWithUser {
  session: StoredSession;
  user: StoredUser;
}

export interface AuthRepository {
  findUserByUsername(username: string): Promise<StoredUser | null>;
  createUserIfAbsent(input: {
    username: CoupleUsername;
    displayName: string;
    passwordHash: string;
  }): Promise<boolean>;
  createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<StoredSession>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionWithUser | null>;
  updateSessionExpiry(sessionId: string, expiresAt: Date): Promise<void>;
  deleteSessionByTokenHash(tokenHash: string): Promise<void>;
  deleteAllSessionsForUser(userId: string): Promise<void>;
  deleteExpiredSessions(now: Date): Promise<number>;
  resetPasswordAndRevokeSessions(
    username: CoupleUsername,
    passwordHash: string,
  ): Promise<boolean>;
}

export interface AuthService {
  seedCoupleUsers(passwords: {
    thiago: string;
    nathaly: string;
  }): Promise<{ created: CoupleUsername[] }>;
  authenticate(
    username: string,
    password: string,
  ): Promise<{ user: AuthUser; rawToken: string; expiresAt: Date } | null>;
  validateSession(
    rawToken: string,
  ): Promise<{ user: AuthUser; expiresAt: Date; renewed: boolean } | null>;
  logout(rawToken: string): Promise<void>;
  cleanupExpiredSessions(now?: Date): Promise<number>;
  resetPassword(username: CoupleUsername, newPassword: string): Promise<void>;
}

export interface AuthServiceOptions {
  now?: () => Date;
}

function toStoredUser(row: {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
}): StoredUser | null {
  const parsedUsername = usernameSchema.safeParse(row.username);
  if (!parsedUsername.success) {
    return null;
  }
  return {
    id: row.id,
    username: parsedUsername.data,
    displayName: row.displayName,
    passwordHash: row.passwordHash,
  };
}

function toAuthUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
  };
}

/** PostgreSQL-backed AuthRepository powered by Drizzle ORM. */
export function createPgAuthRepository(db: AppDatabase): AuthRepository {
  return {
    async findUserByUsername(username: string): Promise<StoredUser | null> {
      const [row] = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          passwordHash: users.passwordHash,
        })
        .from(users)
        .where(eq(users.username, username))
        .limit(1);

      return row ? toStoredUser(row) : null;
    },

    async createUserIfAbsent(input: {
      username: CoupleUsername;
      displayName: string;
      passwordHash: string;
    }): Promise<boolean> {
      const inserted = await db
        .insert(users)
        .values({
          username: input.username,
          displayName: input.displayName,
          passwordHash: input.passwordHash,
        })
        .onConflictDoNothing({ target: users.username })
        .returning({ id: users.id });

      return inserted.length > 0;
    },

    async createSession(input: {
      userId: string;
      tokenHash: string;
      expiresAt: Date;
    }): Promise<StoredSession> {
      const [row] = await db
        .insert(sessions)
        .values({
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
        })
        .returning({
          id: sessions.id,
          userId: sessions.userId,
          tokenHash: sessions.tokenHash,
          expiresAt: sessions.expiresAt,
        });

      if (!row) {
        throw new Error('Failed to create session record');
      }
      return row;
    },

    async findSessionByTokenHash(
      tokenHash: string,
    ): Promise<SessionWithUser | null> {
      const [row] = await db
        .select({
          sessionId: sessions.id,
          sessionUserId: sessions.userId,
          sessionTokenHash: sessions.tokenHash,
          sessionExpiresAt: sessions.expiresAt,
          userId: users.id,
          username: users.username,
          displayName: users.displayName,
          passwordHash: users.passwordHash,
        })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(eq(sessions.tokenHash, tokenHash))
        .limit(1);

      if (!row) {
        return null;
      }
      const user = toStoredUser({
        id: row.userId,
        username: row.username,
        displayName: row.displayName,
        passwordHash: row.passwordHash,
      });
      if (!user) {
        return null;
      }

      return {
        session: {
          id: row.sessionId,
          userId: row.sessionUserId,
          tokenHash: row.sessionTokenHash,
          expiresAt: row.sessionExpiresAt,
        },
        user,
      };
    },

    async updateSessionExpiry(sessionId: string, expiresAt: Date): Promise<void> {
      await db
        .update(sessions)
        .set({ expiresAt })
        .where(eq(sessions.id, sessionId));
    },

    async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    },

    async deleteAllSessionsForUser(userId: string): Promise<void> {
      await db.delete(sessions).where(eq(sessions.userId, userId));
    },

    async deleteExpiredSessions(now: Date): Promise<number> {
      const deleted = await db
        .delete(sessions)
        .where(lte(sessions.expiresAt, now))
        .returning({ id: sessions.id });
      return deleted.length;
    },

    async resetPasswordAndRevokeSessions(
      username: CoupleUsername,
      passwordHash: string,
    ): Promise<boolean> {
      return db.transaction(async (tx) => {
        const [updated] = await tx
          .update(users)
          .set({ passwordHash })
          .where(eq(users.username, username))
          .returning({ id: users.id });

        if (!updated) {
          return false;
        }

        await tx.delete(sessions).where(eq(sessions.userId, updated.id));
        return true;
      });
    },
  };
}

/** Creates the two-user authentication service backed by the given AuthRepository. */
export function createAuthService(
  repo: AuthRepository,
  options: AuthServiceOptions = {},
): AuthService {
  const now = options.now ?? (() => new Date());

  return {
    async seedCoupleUsers(passwords: {
      thiago: string;
      nathaly: string;
    }): Promise<{ created: CoupleUsername[] }> {
      const created: CoupleUsername[] = [];

      for (const username of COUPLE_USERNAMES) {
        const existing = await repo.findUserByUsername(username);
        if (existing) {
          continue;
        }
        const passwordHash = await cryptoLib.hashPassword(passwords[username]);
        const inserted = await repo.createUserIfAbsent({
          username,
          displayName: COUPLE_DISPLAY_NAMES[username],
          passwordHash,
        });
        if (inserted) {
          created.push(username);
        }
      }

      return { created };
    },

    async authenticate(
      username: string,
      password: string,
    ): Promise<{ user: AuthUser; rawToken: string; expiresAt: Date } | null> {
      const normalizedUsername = username.trim().toLowerCase();
      const user = await repo.findUserByUsername(normalizedUsername);
      const hashToVerify = user ? user.passwordHash : DUMMY_PASSWORD_HASH;
      const passwordMatches = await cryptoLib.verifyPassword(
        password,
        hashToVerify,
      );

      if (!user || !passwordMatches) {
        return null;
      }

      const rawToken = cryptoLib.generateSessionToken();
      const tokenHash = cryptoLib.hashToken(rawToken);
      const expiresAt = new Date(now().getTime() + SESSION_TTL_MS);

      await repo.createSession({
        userId: user.id,
        tokenHash,
        expiresAt,
      });

      return {
        user: toAuthUser(user),
        rawToken,
        expiresAt,
      };
    },

    async validateSession(
      rawToken: string,
    ): Promise<{ user: AuthUser; expiresAt: Date; renewed: boolean } | null> {
      if (!rawToken || rawToken.trim().length === 0) {
        return null;
      }

      const tokenHash = cryptoLib.hashToken(rawToken);
      const found = await repo.findSessionByTokenHash(tokenHash);
      if (!found) {
        return null;
      }

      const currentMs = now().getTime();
      const remainingMs = found.session.expiresAt.getTime() - currentMs;
      if (remainingMs <= 0) {
        await repo.deleteSessionByTokenHash(tokenHash);
        return null;
      }

      if (remainingMs < SESSION_RENEW_THRESHOLD_MS) {
        const renewedExpiresAt = new Date(currentMs + SESSION_TTL_MS);
        await repo.updateSessionExpiry(found.session.id, renewedExpiresAt);
        return {
          user: toAuthUser(found.user),
          expiresAt: renewedExpiresAt,
          renewed: true,
        };
      }

      return {
        user: toAuthUser(found.user),
        expiresAt: found.session.expiresAt,
        renewed: false,
      };
    },

    async logout(rawToken: string): Promise<void> {
      if (!rawToken || rawToken.trim().length === 0) {
        return;
      }
      await repo.deleteSessionByTokenHash(cryptoLib.hashToken(rawToken));
    },

    async cleanupExpiredSessions(cutoff?: Date): Promise<number> {
      return repo.deleteExpiredSessions(cutoff ?? now());
    },

    async resetPassword(
      username: CoupleUsername,
      newPassword: string,
    ): Promise<void> {
      const passwordHash = await cryptoLib.hashPassword(newPassword);
      const updated = await repo.resetPasswordAndRevokeSessions(
        username,
        passwordHash,
      );
      if (!updated) {
        throw new Error(`User not found: ${username}`);
      }
    },
  };
}
