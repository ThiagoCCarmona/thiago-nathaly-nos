// Reject ASCII control characters (including \t, \n, \r) that WHATWG URL strips before parsing.
const ASCII_CONTROL_RE = /[\u0000-\u001f\u007f]/;

/**
 * Validates a notification deep-link or redirect candidate and returns a safe
 * same-origin relative path (`pathname + search + hash`), defaulting to `/app`.
 */
export function toSafeSameOriginPath(raw: unknown, origin: string): string {
  if (typeof raw !== 'string') {
    return '/app';
  }
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    ASCII_CONTROL_RE.test(trimmed)
  ) {
    return '/app';
  }

  try {
    const parsed = new URL(trimmed, origin);
    if (parsed.origin !== origin) {
      return '/app';
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/app';
  }
}
