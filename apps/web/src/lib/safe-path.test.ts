import { describe, expect, it } from 'vitest';
import { toSafeSameOriginPath } from './safe-path';

const ORIGIN = 'https://nos.tccodes.com.br';

describe('toSafeSameOriginPath', () => {
  it('preserves valid same-origin relative paths with query and hash', () => {
    expect(toSafeSameOriginPath('/app/chat?id=1#top', ORIGIN)).toBe(
      '/app/chat?id=1#top',
    );
    expect(toSafeSameOriginPath('/app/mapa', ORIGIN)).toBe('/app/mapa');
    expect(toSafeSameOriginPath('  /app/hub?tab=sessao  ', ORIGIN)).toBe(
      '/app/hub?tab=sessao',
    );
  });

  it('rejects backslash, ASCII control, protocol-relative, and cross-origin bypasses', () => {
    expect(toSafeSameOriginPath('/\\evil.com', ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath('/\t/evil.com', ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath('/\n/evil.com', ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath('/\r/evil.com', ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath('https://evil.com', ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath('http://evil.com/app', ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath('//evil.com', ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath('javascript:alert(1)', ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath('', ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath(undefined, ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath(null, ORIGIN)).toBe('/app');
    expect(toSafeSameOriginPath(42, ORIGIN)).toBe('/app');
  });
});
