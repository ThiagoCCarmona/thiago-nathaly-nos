import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import { APP_DOMAIN } from '@nos/shared';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { AppEnv } from '../config/env.js';

export interface PublicOgMeta {
  description?: string | null;
  imageUrl?: string | null;
}

export interface SpaRoutesOptions {
  env: AppEnv;
  webDistDir?: string;
  getPublicOgMeta?: () => Promise<PublicOgMeta>;
}

const OPEN_GRAPH_TAGS = [
  {
    key: 'property="og:title"',
    tag: '<meta property="og:title" content="Nós — Thiago &amp; Nathaly" />',
  },
  {
    key: 'property="og:url"',
    tag: `<meta property="og:url" content="https://${APP_DOMAIN}" />`,
  },
  {
    key: 'property="og:type"',
    tag: '<meta property="og:type" content="website" />',
  },
] as const;

function normalizeForComparison(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function pathsOverlap(dirA: string, dirB: string): boolean {
  const normA = normalizeForComparison(dirA);
  const normB = normalizeForComparison(dirB);
  const relAB = path.relative(normA, normB);
  const relBA = path.relative(normB, normA);
  const aContainsB = relAB === '' || (!relAB.startsWith('..') && !path.isAbsolute(relAB));
  const bContainsA = relBA === '' || (!relBA.startsWith('..') && !path.isAbsolute(relBA));
  return aContainsB || bContainsA;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function upsertOgMetaTag(
  html: string,
  property: 'og:description' | 'og:image',
  content: string,
): string {
  const escapedContent = escapeHtmlAttr(content);
  const tag = `<meta property="${property}" content="${escapedContent}" />`;
  const existingPattern = new RegExp(
    `<meta\\b(?=[^>]*\\bproperty\\s*=\\s*(?:"${property}"|'${property}'))[^>]*>`,
    'i',
  );

  if (existingPattern.test(html)) {
    return html.replace(existingPattern, () => tag);
  }

  const headCloseMatch = /<\/head>/i.exec(html);
  if (!headCloseMatch) {
    return html;
  }

  const insertAt = headCloseMatch.index;
  return `${html.slice(0, insertAt)}    ${tag}\n  ${html.slice(insertAt)}`;
}

async function renderIndexHtml(
  baseHtml: string,
  getPublicOgMeta: SpaRoutesOptions['getPublicOgMeta'],
  log: FastifyBaseLogger,
): Promise<string> {
  if (!getPublicOgMeta) {
    return baseHtml;
  }

  let meta: PublicOgMeta;
  try {
    meta = await getPublicOgMeta();
  } catch (err: unknown) {
    log.warn(
      { err },
      'Failed to load dynamic OpenGraph metadata; falling back to base index.html',
    );
    return baseHtml;
  }

  let html = baseHtml;
  const description = meta.description?.trim();
  if (description) {
    html = upsertOgMetaTag(html, 'og:description', description);
  }
  const imageUrl = meta.imageUrl?.trim();
  if (imageUrl) {
    html = upsertOgMetaTag(html, 'og:image', imageUrl);
  }
  return html;
}

function injectOpenGraphTags(html: string): string {
  const missingTags = OPEN_GRAPH_TAGS.filter(
    ({ key }) => !html.toLowerCase().includes(key.toLowerCase()),
  ).map(({ tag }) => `    ${tag}`);

  if (missingTags.length === 0) {
    return html;
  }

  const headCloseMatch = /<\/head>/i.exec(html);
  if (!headCloseMatch) {
    return html;
  }

  const insertAt = headCloseMatch.index;
  return `${html.slice(0, insertAt)}${missingTags.join('\n')}\n  ${html.slice(insertAt)}`;
}

async function spaRoutesImpl(
  app: FastifyInstance,
  opts: SpaRoutesOptions,
): Promise<void> {
  const resolvedDistDir = opts.webDistDir
    ? path.resolve(opts.webDistDir)
    : undefined;

  if (resolvedDistDir && pathsOverlap(resolvedDistDir, opts.env.UPLOAD_DIR)) {
    throw new Error(
      `Refusing to serve static directory overlapping UPLOAD_DIR (${opts.env.UPLOAD_DIR})`,
    );
  }

  const indexPath = resolvedDistDir
    ? path.join(resolvedDistDir, 'index.html')
    : undefined;
  const hasSpaBundle =
    resolvedDistDir !== undefined &&
    indexPath !== undefined &&
    existsSync(resolvedDistDir) &&
    existsSync(indexPath);

  if (!hasSpaBundle || !resolvedDistDir || !indexPath) {
    app.setNotFoundHandler(async (_request, reply) => {
      return reply.code(404).send({ error: 'Not Found' });
    });
    return;
  }

  const indexHtml = injectOpenGraphTags(readFileSync(indexPath, 'utf8'));

  // Strictly mount ONLY webDistDir; UPLOAD_DIR is never exposed statically.
  // Exclude index.html so explicit handlers below always inject dynamic OG tags.
  await app.register(fastifyStatic, {
    root: resolvedDistDir,
    prefix: '/',
    index: false,
    wildcard: false,
    globIgnore: ['index.html'],
  });

  app.get('/', async (request, reply) => {
    const html = await renderIndexHtml(
      indexHtml,
      opts.getPublicOgMeta,
      request.log,
    );
    return reply
      .code(200)
      .header('Cache-Control', 'no-cache')
      .type('text/html; charset=utf-8')
      .send(html);
  });

  app.get('/index.html', async (request, reply) => {
    const html = await renderIndexHtml(
      indexHtml,
      opts.getPublicOgMeta,
      request.log,
    );
    return reply
      .code(200)
      .header('Cache-Control', 'no-cache')
      .type('text/html; charset=utf-8')
      .send(html);
  });

  app.setNotFoundHandler(async (request, reply) => {
    const pathname = request.url.split('?')[0] ?? '/';
    const isApiOrWellKnown =
      pathname === '/api' ||
      pathname.startsWith('/api/') ||
      pathname.startsWith('/.well-known/');

    if (
      isApiOrWellKnown ||
      (request.method !== 'GET' && request.method !== 'HEAD')
    ) {
      return reply.code(404).send({ error: 'Not Found' });
    }

    const html = await renderIndexHtml(
      indexHtml,
      opts.getPublicOgMeta,
      request.log,
    );
    return reply
      .code(200)
      .header('Cache-Control', 'no-cache')
      .type('text/html; charset=utf-8')
      .send(html);
  });
}

export const spaRoutes = Object.assign(spaRoutesImpl, {
  [Symbol.for('skip-override')]: true,
});
