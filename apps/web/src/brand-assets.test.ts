// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

const publicDir = path.resolve(import.meta.dirname, '../public');

describe('brand mark & PWA icon assets', () => {
  it('has a valid geometric SVG logo', () => {
    const svg = fs.readFileSync(path.join(publicDir, 'logo.svg'), 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain('viewBox="0 0 512 512"');
    expect(svg).toContain('#FF4D94');
  });

  it('has all required iPhone and Android maskable PNG icons at exact dimensions', async () => {
    const expected: Array<[string, number]> = [
      ['icons/apple-touch-icon-180.png', 180],
      ['icons/icon-192.png', 192],
      ['icons/icon-512.png', 512],
      ['icons/icon-maskable-512.png', 512],
    ];
    for (const [rel, size] of expected) {
      const meta = await sharp(path.join(publicDir, rel)).metadata();
      expect(meta.format).toBe('png');
      expect(meta.width).toBe(size);
      expect(meta.height).toBe(size);
    }
  });
});
