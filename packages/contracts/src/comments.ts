import { z } from 'zod';

const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const commentAuthorSchema = z
  .strictObject({
    // Tombstoned comments project an empty author name; non-empty is enforced
    // at write time by createCommentRequestSchema.
    name: z.string().max(80),
    websiteUrl: z.httpUrl().optional(),
  })
  .meta({ id: 'CommentAuthor' });

export const commentPublicSchema = z
  .strictObject({
    id: z.string().min(1),
    pageId: z.string().min(1),
    parentId: z.string().min(1).nullable(),
    rootId: z.string().min(1),
    replyToId: z.string().min(1).nullable(),
    depth: z.number().int().nonnegative(),
    author: commentAuthorSchema.extend({
      badge: z.string().min(1).max(40).optional(),
    }),
    safeHtml: z.string(),
    plainText: z.string(),
    status: z.enum(['published', 'pending', 'deleted']),
    upVotes: z.number().int().nonnegative(),
    downVotes: z.number().int().nonnegative(),
    replyCount: z.number().int().nonnegative(),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
    viewerVote: z.enum(['up', 'down']).nullable().optional(),
    ownComment: z.boolean().optional(),
  })
  .meta({ id: 'CommentPublic' });

export const threadPageSchema = z
  .strictObject({
    roots: z.array(commentPublicSchema).max(100),
    repliesByRoot: z.record(z.string(), z.array(commentPublicSchema).max(100)),
    nextCursor: z.string().min(1).nullable(),
    totalRoots: z.number().int().nonnegative(),
  })
  .meta({ id: 'ThreadPage' });

export const pagePublicSchema = z
  .strictObject({
    id: z.string().min(1),
    key: z.string().min(1).max(500),
    title: z.string().max(300).nullable(),
    canonicalUrl: z.httpUrl().nullable(),
    status: z.enum(['active', 'locked', 'hidden']),
    commentCount: z.number().int().nonnegative(),
    rootCount: z.number().int().nonnegative(),
    lastCommentedAt: isoDateTimeSchema.nullable(),
  })
  .meta({ id: 'PagePublic' });

export const siteChallengeSchema = z
  .strictObject({
    provider: z.literal('turnstile'),
    siteKey: z.string().min(1).max(100),
    mode: z.enum(['managed', 'non-interactive']),
  })
  .meta({ id: 'SiteChallenge' });

export const sitePublicSchema = z
  .strictObject({
    key: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    locale: z.string().min(1).max(35),
    configVersion: z.number().int().nonnegative(),
    features: z.strictObject({
      guestCommenting: z.boolean(),
      voting: z.boolean(),
    }),
    challenge: siteChallengeSchema.optional(),
  })
  .meta({ id: 'SitePublic' });

export const publicBootstrapResponseSchema = z
  .strictObject({
    site: sitePublicSchema,
    page: pagePublicSchema,
    threads: threadPageSchema,
    serverTime: isoDateTimeSchema,
  })
  .meta({ id: 'PublicBootstrapResponse' });

export const challengeSchema = z
  .strictObject({
    provider: z.literal('turnstile'),
    token: z.string().min(1).max(2048),
    action: z.literal('comment-create'),
  })
  .meta({ id: 'Challenge' });

export const createCommentRequestSchema = z
  .strictObject({
    page: z.strictObject({
      key: z.string().min(1).max(500),
      title: z.string().min(1).max(300).optional(),
      canonicalUrl: z.httpUrl().optional(),
    }),
    parentId: z.string().min(1).nullable().optional(),
    replyToId: z.string().min(1).nullable().optional(),
    content: z.strictObject({
      format: z.literal('markdown'),
      value: z.string().min(1).max(10000),
    }),
    author: z
      .strictObject({
        displayName: z.string().min(1).max(80),
        websiteUrl: z.httpUrl().optional(),
      })
      .optional(),
    challenge: challengeSchema.optional(),
    client: z.strictObject({
      sdkVersion: z.string().min(1).max(40),
      timeToSubmitMs: z.number().int().nonnegative().optional(),
      honeypot: z.string().max(200).optional(),
    }),
  })
  .meta({ id: 'CreateCommentRequest' });

export const createCommentResponseSchema = z
  .strictObject({
    comment: commentPublicSchema,
    disposition: z.enum(['published', 'pending']),
    guestToken: z.string().min(1).optional(),
  })
  .meta({ id: 'CreateCommentResponse' });

export const updateCommentRequestSchema = z
  .strictObject({
    content: z.strictObject({
      format: z.literal('markdown'),
      value: z.string().min(1).max(10000),
    }),
    version: z.number().int().min(1),
  })
  .meta({ id: 'UpdateCommentRequest' });

export const voteRequestSchema = z
  .strictObject({
    value: z.enum(['up', 'down']),
  })
  .meta({ id: 'VoteRequest' });

export const commentListResponseSchema = z
  .strictObject({
    threads: threadPageSchema,
    page: pagePublicSchema,
  })
  .meta({ id: 'CommentListResponse' });

export const commentRepliesResponseSchema = z
  .strictObject({
    replies: z.array(commentPublicSchema).max(100),
    nextCursor: z.string().min(1).nullable(),
  })
  .meta({ id: 'CommentRepliesResponse' });

export const commentResponseSchema = z
  .strictObject({
    comment: commentPublicSchema,
  })
  .meta({ id: 'CommentResponse' });

export type Challenge = z.infer<typeof challengeSchema>;
export type SiteChallenge = z.infer<typeof siteChallengeSchema>;
export type CommentAuthor = z.infer<typeof commentAuthorSchema>;
export type CommentPublic = z.infer<typeof commentPublicSchema>;
export type ThreadPage = z.infer<typeof threadPageSchema>;
export type PagePublic = z.infer<typeof pagePublicSchema>;
export type SitePublic = z.infer<typeof sitePublicSchema>;
export type PublicBootstrapResponse = z.infer<typeof publicBootstrapResponseSchema>;
export type CreateCommentRequest = z.infer<typeof createCommentRequestSchema>;
export type CreateCommentResponse = z.infer<typeof createCommentResponseSchema>;
export type UpdateCommentRequest = z.infer<typeof updateCommentRequestSchema>;
export type VoteRequest = z.infer<typeof voteRequestSchema>;
export type CommentListResponse = z.infer<typeof commentListResponseSchema>;
export type CommentRepliesResponse = z.infer<typeof commentRepliesResponseSchema>;
export type CommentResponse = z.infer<typeof commentResponseSchema>;
