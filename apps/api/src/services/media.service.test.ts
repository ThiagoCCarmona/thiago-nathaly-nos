import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AuthUser } from '@nos/shared';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createMediaService,
  createPgMediaRepository,
  MAX_MEDIA_BYTES,
  MediaValidationError,
} from './media.service.js';
import type { AppDatabase } from '../db/client.js';
import type { MediaVisibilityScope } from '../db/schema.js';
import { createInMemoryMediaRepository } from './media.test-helpers.js';

const tempDirs: string[] = [];

function createTempUploadDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'nos-media-service-'));
  tempDirs.push(dir);
  return dir;
}

const viewerUser: AuthUser = {
  id: '00000000-0000-4000-a000-000000000010',
  username: 'thiago',
  displayName: 'Thiago',
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('MediaService', () => {
  it('converts JPEG with EXIF GPS metadata to WebP <= 1920px and strips EXIF/IPTC/XMP', async () => {
    const uploadDir = createTempUploadDir();
    const repo = createInMemoryMediaRepository();
    const service = createMediaService(repo, { uploadDir });

    const inputJpeg = await sharp({
      create: {
        width: 2400,
        height: 1600,
        channels: 3,
        background: { r: 255, g: 77, b: 148 },
      },
    })
      .withExif({
        IFD3: {
          GPSLatitudeRef: 'S',
          GPSLatitude: '23/1 33/1 0/1',
          GPSLongitudeRef: 'W',
          GPSLongitude: '46/1 38/1 0/1',
        },
      })
      .jpeg({ quality: 90 })
      .toBuffer();

    const inputMeta = await sharp(inputJpeg).metadata();
    expect(inputMeta.exif).toBeDefined();

    const record = await service.uploadImage({
      buffer: inputJpeg,
      declaredMime: 'image/jpeg',
      scope: 'post',
      ownerUserId: viewerUser.id,
    });

    expect(record.mimeType).toBe('image/webp');
    expect(record.visibilityScope).toBe('post');
    expect(record.width).toBe(1920);
    expect(record.height).toBe(1280);
    expect(record.sizeBytes).toBeGreaterThan(0);

    const storedPath = path.join(uploadDir, record.storagePath);
    expect(path.dirname(path.resolve(storedPath))).toBe(path.resolve(uploadDir));
    const storedBytes = readFileSync(storedPath);
    expect(storedBytes.byteLength).toBe(record.sizeBytes);

    const storedMeta = await sharp(storedBytes).metadata();
    expect(storedMeta.format).toBe('webp');
    expect(storedMeta.width).toBeLessThanOrEqual(1920);
    expect(storedMeta.height).toBeLessThanOrEqual(1920);
    expect(storedMeta.exif).toBeUndefined();
    expect(storedMeta.iptc).toBeUndefined();
    expect(storedMeta.xmp).toBeUndefined();
  });

  it('auto-orients image pixels from EXIF Orientation before stripping EXIF', async () => {
    const uploadDir = createTempUploadDir();
    const repo = createInMemoryMediaRepository();
    const service = createMediaService(repo, { uploadDir });

    const rotatedJpeg = await sharp({
      create: {
        width: 80,
        height: 40,
        channels: 3,
        background: { r: 56, g: 189, b: 248 },
      },
    })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();

    const beforeMeta = await sharp(rotatedJpeg).metadata();
    expect(beforeMeta.orientation).toBe(6);

    const record = await service.uploadImage({
      buffer: rotatedJpeg,
      declaredMime: 'image/jpeg',
      scope: 'timeline',
      ownerUserId: viewerUser.id,
    });

    const storedMeta = await sharp(
      readFileSync(path.join(uploadDir, record.storagePath)),
    ).metadata();
    expect(storedMeta.format).toBe('webp');
    expect(storedMeta.width).toBe(40);
    expect(storedMeta.height).toBe(80);
    expect(storedMeta.exif).toBeUndefined();
    expect(storedMeta.orientation).toBeUndefined();
  });

  it('keeps transparent PNG for private_frame resized to 512x512 contain with alpha and no EXIF', async () => {
    const uploadDir = createTempUploadDir();
    const repo = createInMemoryMediaRepository();
    const service = createMediaService(repo, { uploadDir });

    const framePng = await sharp({
      create: {
        width: 640,
        height: 320,
        channels: 4,
        background: { r: 255, g: 77, b: 148, alpha: 0.4 },
      },
    })
      .withExif({
        IFD0: { ImageDescription: 'secret-frame-metadata' },
      })
      .png()
      .toBuffer();

    const record = await service.uploadImage({
      buffer: framePng,
      declaredMime: 'image/png',
      scope: 'private_frame',
      ownerUserId: viewerUser.id,
    });

    expect(record.mimeType).toBe('image/png');
    expect(record.width).toBe(512);
    expect(record.height).toBe(512);

    const storedMeta = await sharp(
      readFileSync(path.join(uploadDir, record.storagePath)),
    ).metadata();
    expect(storedMeta.format).toBe('png');
    expect(storedMeta.hasAlpha).toBe(true);
    expect(storedMeta.width).toBe(512);
    expect(storedMeta.height).toBe(512);
    expect(storedMeta.exif).toBeUndefined();
  });

  it('crops private_avatar to 512x512 cover WebP and strips EXIF', async () => {
    const uploadDir = createTempUploadDir();
    const repo = createInMemoryMediaRepository();
    const service = createMediaService(repo, { uploadDir });

    const avatarJpeg = await sharp({
      create: {
        width: 800,
        height: 400,
        channels: 3,
        background: { r: 52, g: 211, b: 153 },
      },
    })
      .withExif({
        IFD3: {
          GPSLatitudeRef: 'S',
          GPSLatitude: '23/1 33/1 0/1',
        },
      })
      .jpeg()
      .toBuffer();

    const record = await service.uploadImage({
      buffer: avatarJpeg,
      declaredMime: 'image/jpeg',
      scope: 'private_avatar',
      ownerUserId: viewerUser.id,
    });

    expect(record.mimeType).toBe('image/webp');
    expect(record.width).toBe(512);
    expect(record.height).toBe(512);

    const storedMeta = await sharp(
      readFileSync(path.join(uploadDir, record.storagePath)),
    ).metadata();
    expect(storedMeta.format).toBe('webp');
    expect(storedMeta.exif).toBeUndefined();
  });

  it('rejects SVG (declared or spoofed), HTML, GIF, garbage bytes, empty buffer, and oversize buffers without writing files', async () => {
    const uploadDir = createTempUploadDir();
    const repo = createInMemoryMediaRepository();
    const service = createMediaService(repo, { uploadDir });

    const svgBuffer = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><script>alert(1)</script></svg>',
      'utf8',
    );
    const htmlBuffer = Buffer.from('<html><body>hi</body></html>', 'utf8');
    // Minimal valid 1x1 GIF89a
    const gifBuffer = Buffer.from(
      'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      'base64',
    );
    const garbageBuffer = Buffer.from('totally-not-an-image-bytes', 'utf8');
    const oversizeBuffer = Buffer.alloc(MAX_MEDIA_BYTES + 1, 0xff);

    const cases: Array<{ buffer: Buffer; declaredMime: string; expectedStatus: 400 | 413 }> = [
      { buffer: svgBuffer, declaredMime: 'image/svg+xml', expectedStatus: 400 },
      { buffer: svgBuffer, declaredMime: 'image/jpeg', expectedStatus: 400 },
      { buffer: htmlBuffer, declaredMime: 'image/png', expectedStatus: 400 },
      { buffer: gifBuffer, declaredMime: 'image/jpeg', expectedStatus: 400 },
      { buffer: garbageBuffer, declaredMime: 'image/jpeg', expectedStatus: 400 },
      { buffer: Buffer.alloc(0), declaredMime: 'image/png', expectedStatus: 400 },
      { buffer: oversizeBuffer, declaredMime: 'image/jpeg', expectedStatus: 413 },
    ];

    for (const testCase of cases) {
      await expect(
        service.uploadImage({
          buffer: testCase.buffer,
          declaredMime: testCase.declaredMime,
          scope: 'post',
          ownerUserId: viewerUser.id,
        }),
      ).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof MediaValidationError &&
          err.statusCode === testCase.expectedStatus,
      );
    }

    expect(readdirSync(uploadDir)).toEqual([]);
  });

  it('enforces scope-checked access and immediately revokes public access when visibility flips', async () => {
    const uploadDir = createTempUploadDir();
    const livePublicIds = new Set<string>();
    const repo = createInMemoryMediaRepository({
      checkPublicLink: (mediaId) => livePublicIds.has(mediaId),
    });
    const service = createMediaService(repo, { uploadDir });

    const png = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();

    const avatar = await service.uploadImage({
      buffer: png,
      declaredMime: 'image/png',
      scope: 'private_avatar',
      ownerUserId: viewerUser.id,
    });
    const frame = await service.uploadImage({
      buffer: png,
      declaredMime: 'image/png',
      scope: 'private_frame',
      ownerUserId: viewerUser.id,
    });
    const postMedia = await service.uploadImage({
      buffer: png,
      declaredMime: 'image/png',
      scope: 'post',
      ownerUserId: viewerUser.id,
    });
    const timelineMedia = await service.uploadImage({
      buffer: png,
      declaredMime: 'image/png',
      scope: 'timeline',
      ownerUserId: viewerUser.id,
    });

    // Private scopes remain 401 for anonymous callers even if setPublicLink/livePublicIds is true
    repo.setPublicLink(avatar.id, true);
    livePublicIds.add(frame.id);
    expect(await service.resolveMediaForRead(avatar.id, null)).toEqual({
      denied: 401,
    });
    expect(await service.resolveMediaForRead(frame.id, null)).toEqual({
      denied: 401,
    });

    const authAvatar = await service.resolveMediaForRead(avatar.id, viewerUser);
    expect('denied' in authAvatar).toBe(false);
    if (!('denied' in authAvatar)) {
      try {
        expect(authAvatar.isPublicCache).toBe(false);
        expect(authAvatar.size).toBe(avatar.sizeBytes);
      } finally {
        await authAvatar.fileHandle.close();
      }
    }

    // Post scope uses setPublicLink: denied when false/unlinked, allowed when true, revoked when flipped back
    expect(await service.resolveMediaForRead(postMedia.id, null)).toEqual({
      denied: 401,
    });
    repo.setPublicLink(postMedia.id, true);
    const publicPost = await service.resolveMediaForRead(postMedia.id, null);
    expect('denied' in publicPost).toBe(false);
    if (!('denied' in publicPost)) {
      try {
        expect(publicPost.isPublicCache).toBe(true);
        expect(publicPost.size).toBe(postMedia.sizeBytes);
      } finally {
        await publicPost.fileHandle.close();
      }
    }
    repo.setPublicLink(postMedia.id, false);
    expect(await service.resolveMediaForRead(postMedia.id, null)).toEqual({
      denied: 401,
    });

    // Timeline scope uses live checkPublicLink callback
    expect(await service.resolveMediaForRead(timelineMedia.id, null)).toEqual({
      denied: 401,
    });
    livePublicIds.add(timelineMedia.id);
    const publicTimeline = await service.resolveMediaForRead(timelineMedia.id, null);
    expect('denied' in publicTimeline).toBe(false);
    if (!('denied' in publicTimeline)) {
      try {
        expect(publicTimeline.isPublicCache).toBe(true);
        expect(publicTimeline.size).toBe(timelineMedia.sizeBytes);
      } finally {
        await publicTimeline.fileHandle.close();
      }
    }
    livePublicIds.delete(timelineMedia.id);
    expect(await service.resolveMediaForRead(timelineMedia.id, null)).toEqual({
      denied: 401,
    });

    // Invalid UUID and missing UUID return 404
    expect(await service.resolveMediaForRead('not-a-uuid', viewerUser)).toEqual({
      denied: 404,
    });
    expect(await service.resolveMediaForRead('../etc/passwd', null)).toEqual({
      denied: 404,
    });
    expect(await service.resolveMediaForRead(randomUUID(), viewerUser)).toEqual({
      denied: 404,
    });
  });

  it('prevents path traversal when storagePath escapes uploadDir and supports deleteMediaFile', async () => {
    const uploadDir = createTempUploadDir();
    const repo = createInMemoryMediaRepository();
    const service = createMediaService(repo, { uploadDir });

    const traversalId = randomUUID();
    await repo.createMedia({
      id: traversalId,
      storagePath: '../../etc/passwd',
      mimeType: 'image/webp',
      width: 10,
      height: 10,
      sizeBytes: 10,
      ownerUserId: viewerUser.id,
      visibilityScope: 'private_avatar',
    });
    expect(await service.resolveMediaForRead(traversalId, viewerUser)).toEqual({
      denied: 404,
    });

    const png = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 3,
        background: { r: 10, g: 20, b: 30 },
      },
    })
      .png()
      .toBuffer();
    const uploaded = await service.uploadImage({
      buffer: png,
      declaredMime: 'image/png',
      scope: 'post',
      ownerUserId: viewerUser.id,
    });
    expect(readdirSync(uploadDir)).toContain(uploaded.storagePath);

    await service.deleteMediaFile(uploaded.id);
    expect(readdirSync(uploadDir)).not.toContain(uploaded.storagePath);
    expect(await service.resolveMediaForRead(uploaded.id, viewerUser)).toEqual({
      denied: 404,
    });

    // Safe no-op for invalid or already deleted IDs
    await expect(service.deleteMediaFile('not-a-uuid')).resolves.toBeUndefined();
    await expect(service.deleteMediaFile(uploaded.id)).resolves.toBeUndefined();
  });

  it('createPgMediaRepository.isMediaPubliclyAccessible fails closed for unknown scopes without querying db', async () => {
    let selectCalled = false;
    const stubDb = {
      select() {
        selectCalled = true;
        throw new Error('Unexpected DB query for unknown scope');
      },
    } as unknown as AppDatabase;

    const pgRepo = createPgMediaRepository(stubDb);
    const allowed = await pgRepo.isMediaPubliclyAccessible(
      randomUUID(),
      'future_unrecognized_scope' as MediaVisibilityScope,
    );
    expect(allowed).toBe(false);
    expect(selectCalled).toBe(false);
  });

  it('returns live FileHandle stat size instead of stale DB sizeBytes', async () => {
    const uploadDir = createTempUploadDir();
    const repo = createInMemoryMediaRepository();
    const service = createMediaService(repo, { uploadDir });

    const png = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();
    const uploaded = await service.uploadImage({
      buffer: png,
      declaredMime: 'image/png',
      scope: 'post',
      ownerUserId: viewerUser.id,
    });

    // Replace record with stale sizeBytes to verify resolveMediaForRead stats the opened fd
    await repo.createMedia({
      id: uploaded.id,
      storagePath: uploaded.storagePath,
      mimeType: uploaded.mimeType,
      width: uploaded.width,
      height: uploaded.height,
      sizeBytes: 999999,
      ownerUserId: uploaded.ownerUserId,
      visibilityScope: uploaded.visibilityScope,
    });

    const resolved = await service.resolveMediaForRead(uploaded.id, viewerUser);
    expect('denied' in resolved).toBe(false);
    if (!('denied' in resolved)) {
      try {
        expect(resolved.size).toBe(uploaded.sizeBytes);
        expect(resolved.size).not.toBe(999999);
      } finally {
        await resolved.fileHandle.close();
      }
    }
  });
});
