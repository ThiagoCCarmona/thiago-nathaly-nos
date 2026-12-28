import { z } from 'zod';
import { COUPLE_USERNAMES } from './constants.js';

export const usernameSchema = z.enum(COUPLE_USERNAMES);

/**
 * Login accepts any non-empty username string so the route handler can run
 * constant-time password verification without leaking valid usernames via 400.
 */
export const loginRequestSchema = z.object({
  username: z.string().trim().toLowerCase().min(1),
  password: z.string().min(1),
});

export const resetPasswordInputSchema = z.object({
  user: usernameSchema,
  password: z.string().min(8).max(128),
});

export const authUserSchema = z.object({
  id: z.string(),
  username: usernameSchema,
  displayName: z.string(),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordInputSchema>;
export type AuthUser = z.infer<typeof authUserSchema>;
