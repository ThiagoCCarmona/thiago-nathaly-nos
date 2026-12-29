import rateLimit from '@fastify/rate-limit';
import {
  createSavedPlaceSchema,
  updateLocationSharingSchema,
  updateSavedPlaceSchema,
  type CoupleUsername,
} from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { ptBrRateLimitErrorResponseBuilder } from '../lib/rate-limit.js';
import { requireAuth } from '../plugins/auth.plugin.js';
import {
  LocationConfigError,
  LocationNotFoundError,
  LocationValidationError,
  type LocationService,
} from '../services/location.service.js';
import { isUuid } from '../services/media.service.js';

export interface LocationRoutesOptions {
  locationService: LocationService;
  owntracksRateLimit?: {
    max: number;
    timeWindow: string | number;
  };
}

function authenticateAuthorizationHeader(
  header: string | undefined,
  locationService: LocationService,
): CoupleUsername | null {
  if (!header) {
    return null;
  }
  const trimmed = header.trim();

  const bearerMatch = /^Bearer\s+(\S+)$/i.exec(trimmed);
  if (bearerMatch?.[1]) {
    return locationService.authenticateOwntracksToken(bearerMatch[1]);
  }

  const basicMatch = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(trimmed);
  if (basicMatch?.[1]) {
    const decoded = Buffer.from(basicMatch[1], 'base64').toString('utf8');
    const separatorIdx = decoded.indexOf(':');
    if (separatorIdx === -1) {
      return null;
    }
    const basicUser = decoded.slice(0, separatorIdx).trim().toLowerCase();
    const basicPass = decoded.slice(separatorIdx + 1);
    if (basicUser === 'thiago' || basicUser === 'nathaly') {
      return locationService.authenticateOwntracksToken(basicPass, basicUser);
    }
    return locationService.authenticateOwntracksToken(basicPass);
  }

  return null;
}

/**
 * Registers the token-authenticated OwnTracks ingestion endpoint (rate-limited
 * at 120 req/min/IP) and strictly private live-location & saved-places routes.
 */
export async function locationRoutes(
  app: FastifyInstance,
  opts: LocationRoutesOptions,
): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: ptBrRateLimitErrorResponseBuilder,
  });

  const owntracksLimiter = app.rateLimit({
    max: opts.owntracksRateLimit?.max ?? 120,
    timeWindow: opts.owntracksRateLimit?.timeWindow ?? '1 minute',
  });

  app.post(
    '/api/location/owntracks',
    { preHandler: [owntracksLimiter] },
    async (request, reply) => {
      const username = authenticateAuthorizationHeader(
        request.headers.authorization,
        opts.locationService,
      );
      if (!username) {
        return reply.code(401).send({ error: 'Não autorizado' });
      }

      try {
        const commands = await opts.locationService.ingestOwntracksPayload(
          username,
          request.body,
        );
        return reply.code(200).send(commands);
      } catch (err: unknown) {
        if (err instanceof LocationValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.get(
    '/api/location/overview',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const overview = await opts.locationService.getOverview();
      return reply.code(200).send(overview);
    },
  );

  app.post(
    '/api/location/places',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = createSavedPlaceSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const created = await opts.locationService.createSavedPlace(parsed.data);
        return reply.code(201).send(created);
      } catch (err: unknown) {
        if (err instanceof LocationValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/location/places/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Local não encontrado' });
      }
      const parsed = updateSavedPlaceSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const updated = await opts.locationService.updateSavedPlace(
        request.params.id,
        parsed.data,
      );
      if (!updated) {
        return reply.code(404).send({ error: 'Local não encontrado' });
      }
      return reply.code(200).send(updated);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/location/places/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Local não encontrado' });
      }
      const deleted = await opts.locationService.deleteSavedPlace(
        request.params.id,
      );
      if (!deleted) {
        return reply.code(404).send({ error: 'Local não encontrado' });
      }
      return reply.code(200).send({ ok: true });
    },
  );

  app.post(
    '/api/location/request-refresh',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      try {
        await opts.locationService.requestPartnerRefresh(
          request.authUser.username,
        );
        return reply.code(200).send({ ok: true });
      } catch (err: unknown) {
        if (err instanceof LocationNotFoundError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.patch(
    '/api/location/sharing',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = updateLocationSharingSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        await opts.locationService.setSharingPaused(
          request.authUser.username,
          parsed.data.sharingPaused,
        );
        return reply
          .code(200)
          .send({ sharingPaused: parsed.data.sharingPaused });
      } catch (err: unknown) {
        if (err instanceof LocationNotFoundError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.get(
    '/api/location/owntracks-config',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      try {
        const username = request.authUser.username;
        const config = opts.locationService.buildOtrcConfig(username);
        return reply
          .code(200)
          .header('Content-Type', 'application/json; charset=utf-8')
          .header(
            'Content-Disposition',
            `attachment; filename="nos-${username}.otrc"`,
          )
          .header('Cache-Control', 'no-store')
          .send(JSON.stringify(config, null, 2));
      } catch (err: unknown) {
        if (err instanceof LocationConfigError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );
}
