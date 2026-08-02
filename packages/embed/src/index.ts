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
export { BLUA_PREVIEW_COMMENTS } from './preview-data.js';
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
  type BluaThemeToken,
} from './theme.js';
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

export const BLUA_COMMENTS_TAG = 'blua-comments';
