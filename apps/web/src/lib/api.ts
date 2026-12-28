export class ApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (
    payload &&
    typeof payload === 'object' &&
    'error' in payload &&
    typeof payload.error === 'string' &&
    payload.error.trim().length > 0
  ) {
    return payload.error;
  }
  return fallback;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const message = extractErrorMessage(
      parsed,
      response.status === 401
        ? 'Sessão expirada ou não autenticada'
        : 'Não foi possível concluir a solicitação',
    );
    throw new ApiError(response.status, message);
  }

  return parsed as T;
}

export type MediaUploadScope =
  | 'public_cover'
  | 'post'
  | 'timeline'
  | 'private_avatar'
  | 'private_frame'
  | 'private_chat';

export interface MediaUploadResponse {
  id: string;
  url: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  sizeBytes: number;
}

/**
 * Uploads an image file to POST /api/media/upload using multipart/form-data.
 * The server validates magic bytes and strips EXIF/GPS metadata before persisting.
 */
export async function apiUploadImage(
  file: File,
  scope: MediaUploadScope,
): Promise<MediaUploadResponse> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('scope', scope);

  return apiFetch<MediaUploadResponse>('/api/media/upload', {
    method: 'POST',
    body: formData,
  });
}
