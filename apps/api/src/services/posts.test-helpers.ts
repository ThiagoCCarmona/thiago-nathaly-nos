import { randomUUID } from 'node:crypto';
import type {
  CoupleUsername,
  MediaAttachment,
  PostDto,
  PostLikeResponse,
} from '@nos/shared';
import { isUuid, type MediaRepository } from './media.service.js';
import type {
  CreatePostRecordInput,
  PostsRepository,
  PostVisibilityFilter,
  UpdatePostRecordInput,
} from './posts.service.js';

export interface InMemoryPostUser {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface InMemoryPostsRepositoryOptions {
  getUsers: () => ReadonlyArray<InMemoryPostUser>;
  mediaRepo: Pick<MediaRepository, 'findMediaById'>;
  now?: () => Date;
}

export interface InMemoryPostsRepository extends PostsRepository {
  isMediaPubliclyLinked(mediaId: string): boolean;
}

interface StoredPost {
  id: string;
  authorId: string;
  content: string;
  mediaIds: string[];
  isPublic: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Deterministic in-memory PostsRepository for route and showcase tests.
 * Shares the same persistence and live-link contract as createPgPostsRepository.
 */
export function createInMemoryPostsRepository(
  opts: InMemoryPostsRepositoryOptions,
): InMemoryPostsRepository {
  const now = opts.now ?? (() => new Date());
  const postsById = new Map<string, StoredPost>();
  const likesByPostId = new Map<string, Set<string>>();

  function requireAuthor(authorId: string): InMemoryPostUser {
    const user = opts.getUsers().find((candidate) => candidate.id === authorId);
    if (!user) {
      throw new Error(`Author not found in in-memory users: ${authorId}`);
    }
    return user;
  }

  async function toPostDto(
    stored: StoredPost,
    voterKey: string | null,
  ): Promise<PostDto> {
    const author = requireAuthor(stored.authorId);
    const media: MediaAttachment[] = [];
    for (const mediaId of stored.mediaIds) {
      const record = await opts.mediaRepo.findMediaById(mediaId);
      if (record) {
        media.push({
          id: record.id,
          url: `/api/media/${record.id}`,
          width: record.width,
          height: record.height,
        });
      }
    }
    const likes = likesByPostId.get(stored.id);
    return {
      id: stored.id,
      author: {
        id: author.id,
        username: author.username,
        displayName: author.displayName,
      },
      content: stored.content,
      media,
      isPublic: stored.isPublic,
      likeCount: likes?.size ?? 0,
      likedByMe: voterKey ? Boolean(likes?.has(voterKey)) : false,
      createdAt: stored.createdAt.toISOString(),
      updatedAt: stored.updatedAt.toISOString(),
    };
  }

  return {
    async listPosts(
      filter: PostVisibilityFilter,
      voterKey: string | null,
    ): Promise<PostDto[]> {
      const items = [...postsById.values()]
        .filter((post) => {
          if (filter === 'public') return post.isPublic;
          if (filter === 'private') return !post.isPublic;
          return true;
        })
        .sort((a, b) => {
          const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
          if (timeDiff !== 0) return timeDiff;
          return b.id.localeCompare(a.id);
        });

      return Promise.all(items.map((post) => toPostDto(post, voterKey)));
    },

    async findPostById(
      id: string,
      voterKey: string | null,
    ): Promise<PostDto | null> {
      if (!isUuid(id)) {
        return null;
      }
      const post = postsById.get(id);
      return post ? toPostDto(post, voterKey) : null;
    },

    async createPost(input: CreatePostRecordInput): Promise<PostDto> {
      const timestamp = now();
      const post: StoredPost = {
        id: randomUUID(),
        authorId: input.authorId,
        content: input.content,
        mediaIds: [...input.mediaIds],
        isPublic: input.isPublic,
        createdAt: new Date(timestamp.getTime()),
        updatedAt: new Date(timestamp.getTime()),
      };
      postsById.set(post.id, post);
      return toPostDto(post, null);
    },

    async updatePost(
      id: string,
      input: UpdatePostRecordInput,
      voterKey: string | null = null,
    ): Promise<PostDto | null> {
      if (!isUuid(id)) {
        return null;
      }
      const post = postsById.get(id);
      if (!post) {
        return null;
      }
      if (input.content !== undefined) {
        post.content = input.content;
      }
      if (input.mediaIds !== undefined) {
        post.mediaIds = [...input.mediaIds];
      }
      if (input.isPublic !== undefined) {
        post.isPublic = input.isPublic;
      }
      post.updatedAt = new Date(now().getTime());
      return toPostDto(post, voterKey);
    },

    async deletePost(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      const existed = postsById.delete(id);
      likesByPostId.delete(id);
      return existed;
    },

    async toggleLike(
      postId: string,
      voterKey: string,
      isAuthenticated: boolean,
    ): Promise<PostLikeResponse | null> {
      if (!isUuid(postId)) {
        return null;
      }
      const post = postsById.get(postId);
      if (!post || (!isAuthenticated && !post.isPublic)) {
        return null;
      }

      let likes = likesByPostId.get(postId);
      if (!likes) {
        likes = new Set<string>();
        likesByPostId.set(postId, likes);
      }

      let liked: boolean;
      if (likes.has(voterKey)) {
        likes.delete(voterKey);
        liked = false;
      } else {
        likes.add(voterKey);
        liked = true;
      }

      return { liked, likeCount: likes.size };
    },

    isMediaPubliclyLinked(mediaId: string): boolean {
      for (const post of postsById.values()) {
        if (post.isPublic && post.mediaIds.includes(mediaId)) {
          return true;
        }
      }
      return false;
    },
  };
}
