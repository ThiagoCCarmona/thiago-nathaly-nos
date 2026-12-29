export const PT_BR_RATE_LIMIT_MESSAGE =
  'Muitas tentativas em sequência. Aguarde um instante e tente novamente.';

export interface PtBrRateLimitErrorResponse {
  statusCode: number;
  error: string;
}

/** Builds the uniform pt-BR HTTP 429 payload for all @fastify/rate-limit plugins. */
export function ptBrRateLimitErrorResponseBuilder(): PtBrRateLimitErrorResponse {
  return {
    statusCode: 429,
    error: PT_BR_RATE_LIMIT_MESSAGE,
  };
}
