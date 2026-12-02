import type { BluaCommentView } from './types.js';
import { createPreviewComments } from './preview-data.js';

export {
  BluaApiError,
  createBluaApiClient,
  type ApiBootstrapResponse,
  type ApiCommentPublic,
  type ApiSiteChallenge,
  type BluaApiClient,
  type BluaApiClientConfig,
  type BluaApiErrorInfo,
  type CommentSort,
  type CreateCommentPayload,
  type UpdateCommentPayload,
} from './api-client.js';
export { formatDraft, type BluaDraftFormat, type BluaFormattedDraft } from './formatting.js';
export { avatarHint, validateAvatarInput } from './avatar-input.js';
export const BLUA_PREVIEW_COMMENTS: readonly BluaCommentView[] =
  /* @__PURE__ */ createPreviewComments();
export { formatRelativeTime } from './relative-time.js';
export {
  parseBootstrapScript,
  renderBluaCommentsSsr,
  serializeBluaBootstrap,
  type BluaCommentsSsrOptions,
} from './ssr.js';
export {
  BLUA_DARK_THEME,
  BLUA_DEFAULT_THEME,
  BLUA_THEME_TOKEN_NAMES,
  type BluaThemeMode,
  type BluaThemeToken,
  type BluaThemeTokens,
} from './theme.js';
export type { BluaPluginErrorDetail, BluaRenderContext, BluaRenderPlugin } from './plugins.js';
export type { CommentProps as BluaCommentsOptions } from './adapters/props.js';
export { createBluaFrameUrl, connectBluaFrame, type BluaFrameOptions } from './frame.js';
export {
  BLUA_AVATAR_TONES,
  avatarToneForName,
  initialsForName,
  type BluaAvatarTone,
  type BluaCommentCreateDetail,
  type BluaCommentData,
  type BluaCommentDeleteDetail,
  type BluaCommentStatus,
  type BluaCommentUpdateDetail,
  type BluaCommentView,
  type BluaErrorDetail,
  type BluaReadyDetail,
  type BluaReplyTarget,
  type BluaVoteDetail,
  type BluaVoteValue,
} from './types.js';

export { BLUA_COMMENTS_TAG } from './types.js';
export { translate, localeFor, type Locale } from './messages.js';
