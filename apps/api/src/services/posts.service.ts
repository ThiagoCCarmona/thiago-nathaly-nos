import {
  usernameSchema,
  type CreatePostInput,
  type CoupleUsername,
  type MediaAttachment,
  type PostDto,
  type PostLikeResponse,
  type PublicPostDto,
  type UpdatePostInput,
} from '@nos/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { mediaFiles, postLikes, postMedia, posts, users } from '../db/schema.js';
import { isUuid, type MediaRepository } from './media.service.js';

export const VISITOR_COOKIE_NAME = 'nos_visitor';
export const VISITOR_COOKIE_TTL_SECONDS = 31_536_000;

export type PostVisibilityFilter = 'all' | 'public' | 'private';

export class PostValidationError extends Error {
  readonly statusCode: 400;

  constructor(message: string) {
    super(message);
    this.name = 'PostValidationError';
    this.statusCode = 400;
  }
}

export interface CreatePostRecordInput {
  authorId: string;
  content: string;
  mediaIds: string[];
  isPublic: boolean;
}

export interface UpdatePostRecordInput {
  content?: string;
  mediaIds?: string[];
  isPublic?: boolean;
}

export interface PostsRepository {
  listPosts(
    filter: PostVisibilityFilter,
    voterKey: string | null,
  ): Promise<PostDto[]>;
  findPostById(id: string, voterKey: string | null): Promise<PostDto | null>;
  createPost(input: CreatePostRecordInput): Promise<PostDto>;
  updatePost(
    id: string,
    input: UpdatePostRecordInput,
    voterKey?: string | null,
  ): Promise<PostDto | null>;
  deletePost(id: string): Promise<boolean>;
  toggleLike(
    postId: string,
    voterKey: string,
    isAuthenticated: boolean,
  ): Promise<PostLikeResponse | null>;
}

export interface PostsService {
  listPosts(
    filter: PostVisibilityFilter,
    voterKey: string | null,
  ): Promise<PostDto[]>;
  listPublicPosts(voterKey: string | null): Promise<PublicPostDto[]>;
  createPost(authorId: string, input: CreatePostInput): Promise<PostDto>;
  updatePost(
    id: string,
    input: UpdatePostInput,
    voterKey?: string | null,
  ): Promise<PostDto | null>;
  deletePost(id: string): Promise<boolean>;
  toggleLike(
    postId: string,
    voterKey: string,
    isAuthenticated: boolean,
  ): Promise<PostLikeResponse | null>;
}

interface JoinedPostRow {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  content: string;
  isPublic: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function parseCoupleUsername(value: string): CoupleUsername {
  const parsed = usernameSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid couple username in posts record: ${value}`);
  }
  return parsed.data;
}

function toPublicPostDto(post: PostDto): PublicPostDto {
  return {
    id: post.id,
    authorDisplayName: post.author.displayName,
    content: post.content,
    media: post.media.map((item) => ({
      id: item.id,
      url: item.url,
      width: item.width,
      height: item.height,
    })),
    likeCount: post.likeCount,
    likedByMe: post.likedByMe,
    createdAt: post.createdAt,
  };
}

async function validatePostMediaIds(
  mediaRepo: Pick<MediaRepository, 'findMediaById'>,
  mediaIds: string[],
): Promise<string[]> {
  const uniqueIds = [...new Set(mediaIds)];
  for (const mediaId of uniqueIds) {
    if (!isUuid(mediaId)) {
      throw new PostValidationError('ID de mídia inválido');
    }
    const record = await mediaRepo.findMediaById(mediaId);
    if (!record) {
      throw new PostValidationError('Mídia não encontrada');
    }
    if (record.visibilityScope !== 'post') {
      throw new PostValidationError('Mídia não pertence ao escopo de posts');
    }
  }
  return uniqueIds;
}

async function hydratePosts(
  db: AppDatabase,
  rows: JoinedPostRow[],
  voterKey: string | null,
): Promise<PostDto[]> {
  if (rows.length === 0) {
    return [];
  }

  const postIds = rows.map((row) => row.id);

  const mediaRows = await db
    .select({
      postId: postMedia.postId,
      mediaId: mediaFiles.id,
      width: mediaFiles.width,
      height: mediaFiles.height,
    })
    .from(postMedia)
    .innerJoin(mediaFiles, eq(postMedia.mediaId, mediaFiles.id))
    .where(inArray(postMedia.postId, postIds))
    .orderBy(asc(postMedia.sortOrder), asc(postMedia.mediaId));

  const mediaByPost = new Map<string, MediaAttachment[]>();
  for (const row of mediaRows) {
    const list = mediaByPost.get(row.postId) ?? [];
    list.push({
      id: row.mediaId,
      url: `/api/media/${row.mediaId}`,
      width: row.width,
      height: row.height,
    });
    mediaByPost.set(row.postId, list);
  }

  const likeCountRows = await db
    .select({
      postId: postLikes.postId,
      count: sql<number>`count(*)::int`,
    })
    .from(postLikes)
    .where(inArray(postLikes.postId, postIds))
    .groupBy(postLikes.postId);

  const likeCountByPost = new Map<string, number>();
  for (const row of likeCountRows) {
    likeCountByPost.set(row.postId, row.count);
  }

  const likedPostIds = new Set<string>();
  if (voterKey) {
    const likedRows = await db
      .select({ postId: postLikes.postId })
      .from(postLikes)
      .where(
        and(inArray(postLikes.postId, postIds), eq(postLikes.voterKey, voterKey)),
      );
    for (const row of likedRows) {
      likedPostIds.add(row.postId);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    author: {
      id: row.authorId,
      username: parseCoupleUsername(row.authorUsername),
      displayName: row.authorDisplayName,
    },
    content: row.content,
    media: mediaByPost.get(row.id) ?? [],
    isPublic: row.isPublic,
    likeCount: likeCountByPost.get(row.id) ?? 0,
    likedByMe: likedPostIds.has(row.id),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

/** PostgreSQL-backed PostsRepository powered by Drizzle ORM. */
export function createPgPostsRepository(db: AppDatabase): PostsRepository {
  async function selectPostRowsById(id: string): Promise<JoinedPostRow[]> {
    return db
      .select({
        id: posts.id,
        authorId: users.id,
        authorUsername: users.username,
        authorDisplayName: users.displayName,
        content: posts.content,
        isPublic: posts.isPublic,
        createdAt: posts.createdAt,
        updatedAt: posts.updatedAt,
      })
      .from(posts)
      .innerJoin(users, eq(posts.authorId, users.id))
      .where(eq(posts.id, id))
      .limit(1);
  }

  return {
    async listPosts(
      filter: PostVisibilityFilter,
      voterKey: string | null,
    ): Promise<PostDto[]> {
      const baseQuery = db
        .select({
          id: posts.id,
          authorId: users.id,
          authorUsername: users.username,
          authorDisplayName: users.displayName,
          content: posts.content,
          isPublic: posts.isPublic,
          createdAt: posts.createdAt,
          updatedAt: posts.updatedAt,
        })
        .from(posts)
        .innerJoin(users, eq(posts.authorId, users.id));

      const filteredQuery =
        filter === 'public'
          ? baseQuery.where(eq(posts.isPublic, true))
          : filter === 'private'
            ? baseQuery.where(eq(posts.isPublic, false))
            : baseQuery;

      const rows = await filteredQuery.orderBy(
        desc(posts.createdAt),
        desc(posts.id),
      );
      return hydratePosts(db, rows, voterKey);
    },

    async findPostById(
      id: string,
      voterKey: string | null,
    ): Promise<PostDto | null> {
      if (!isUuid(id)) {
        return null;
      }
      const rows = await selectPostRowsById(id);
      const hydrated = await hydratePosts(db, rows, voterKey);
      return hydrated[0] ?? null;
    },

    async createPost(input: CreatePostRecordInput): Promise<PostDto> {
      const createdId = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(posts)
          .values({
            authorId: input.authorId,
            content: input.content,
            isPublic: input.isPublic,
          })
          .returning({ id: posts.id });

        if (!inserted) {
          throw new Error('Failed to create post');
        }

        if (input.mediaIds.length > 0) {
          await tx.insert(postMedia).values(
            input.mediaIds.map((mediaId, index) => ({
              postId: inserted.id,
              mediaId,
              sortOrder: index,
            })),
          );
        }

        return inserted.id;
      });

      const rows = await selectPostRowsById(createdId);
      const hydrated = await hydratePosts(db, rows, null);
      if (!hydrated[0]) {
        throw new Error('Failed to load created post');
      }
      return hydrated[0];
    },

    async updatePost(
      id: string,
      input: UpdatePostRecordInput,
      voterKey: string | null = null,
    ): Promise<PostDto | null> {
      if (!isUuid(id)) {
        return null;
      }

      const found = await db.transaction(async (tx) => {
        const updates: Partial<typeof posts.$inferInsert> = {
          updatedAt: new Date(),
        };
        if (input.content !== undefined) {
          updates.content = input.content;
        }
        if (input.isPublic !== undefined) {
          updates.isPublic = input.isPublic;
        }

        const [updated] = await tx
          .update(posts)
          .set(updates)
          .where(eq(posts.id, id))
          .returning({ id: posts.id });

        if (!updated) {
          return false;
        }

        if (input.mediaIds !== undefined) {
          await tx.delete(postMedia).where(eq(postMedia.postId, id));
          if (input.mediaIds.length > 0) {
            await tx.insert(postMedia).values(
              input.mediaIds.map((mediaId, index) => ({
                postId: id,
                mediaId,
                sortOrder: index,
              })),
            );
          }
        }

        return true;
      });

      if (!found) {
        return null;
      }

      const rows = await selectPostRowsById(id);
      const hydrated = await hydratePosts(db, rows, voterKey);
      return hydrated[0] ?? null;
    },

    async deletePost(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      const deleted = await db
        .delete(posts)
        .where(eq(posts.id, id))
        .returning({ id: posts.id });
      return deleted.length > 0;
    },

    async toggleLike(
      postId: string,
      voterKey: string,
      isAuthenticated: boolean,
    ): Promise<PostLikeResponse | null> {
      if (!isUuid(postId)) {
        return null;
      }

      return db.transaction(async (tx) => {
        const [post] = await tx
          .select({ id: posts.id, isPublic: posts.isPublic })
          .from(posts)
          .where(eq(posts.id, postId))
          .for('update');

        if (!post || (!isAuthenticated && !post.isPublic)) {
          return null;
        }

        const removed = await tx
          .delete(postLikes)
          .where(
            and(eq(postLikes.postId, postId), eq(postLikes.voterKey, voterKey)),
          )
          .returning({ postId: postLikes.postId });

        let liked: boolean;
        if (removed.length > 0) {
          liked = false;
        } else {
          await tx
            .insert(postLikes)
            .values({ postId, voterKey })
            .onConflictDoNothing();
          liked = true;
        }

        const [countRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(postLikes)
          .where(eq(postLikes.postId, postId));

        return {
          liked,
          likeCount: countRow?.count ?? 0,
        };
      });
    },
  };
}

/**
 * Creates the couple feed service enforcing post media scope checks,
 * shared partner editing rights, private-post anonymity guards, and
 * strict public DTO projection.
 */
export function createPostsService(
  repo: PostsRepository,
  mediaRepo: Pick<MediaRepository, 'findMediaById'>,
): PostsService {
  return {
    async listPosts(
      filter: PostVisibilityFilter,
      voterKey: string | null,
    ): Promise<PostDto[]> {
      return repo.listPosts(filter, voterKey);
    },

    async listPublicPosts(voterKey: string | null): Promise<PublicPostDto[]> {
      const publicPosts = await repo.listPosts('public', voterKey);
      return publicPosts.map(toPublicPostDto);
    },

    async createPost(authorId: string, input: CreatePostInput): Promise<PostDto> {
      const mediaIds = await validatePostMediaIds(mediaRepo, input.mediaIds);
      if (input.content.length === 0 && mediaIds.length === 0) {
        throw new PostValidationError(
          'Post precisa de texto ou pelo menos uma mídia',
        );
      }
      return repo.createPost({
        authorId,
        content: input.content,
        mediaIds,
        isPublic: input.isPublic,
      });
    },

    async updatePost(
      id: string,
      input: UpdatePostInput,
      voterKey: string | null = null,
    ): Promise<PostDto | null> {
      if (!isUuid(id)) {
        return null;
      }

      const existing = await repo.findPostById(id, voterKey);
      if (!existing) {
        return null;
      }

      const nextContent =
        input.content !== undefined ? input.content : existing.content;
      const validatedMediaIds =
        input.mediaIds !== undefined
          ? await validatePostMediaIds(mediaRepo, input.mediaIds)
          : undefined;
      const nextMediaCount =
        validatedMediaIds !== undefined
          ? validatedMediaIds.length
          : existing.media.length;

      if (nextContent.length === 0 && nextMediaCount === 0) {
        throw new PostValidationError(
          'Post precisa de texto ou pelo menos uma mídia',
        );
      }

      const patch: UpdatePostRecordInput = {};
      if (input.content !== undefined) {
        patch.content = input.content;
      }
      if (validatedMediaIds !== undefined) {
        patch.mediaIds = validatedMediaIds;
      }
      if (input.isPublic !== undefined) {
        patch.isPublic = input.isPublic;
      }

      return repo.updatePost(id, patch, voterKey);
    },

    async deletePost(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      return repo.deletePost(id);
    },

    async toggleLike(
      postId: string,
      voterKey: string,
      isAuthenticated: boolean,
    ): Promise<PostLikeResponse | null> {
      if (!isUuid(postId)) {
        return null;
      }
      return repo.toggleLike(postId, voterKey, isAuthenticated);
    },
  };
}
