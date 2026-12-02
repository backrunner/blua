import type { BluaCommentView } from './types.js';

export interface BluaRenderContext {
  readonly comment: BluaCommentView;
  readonly locale: string;
}

/** Enhance the detached, sanitized body before it is displayed. */
export interface BluaRenderPlugin {
  readonly name: string;
  enhance(body: DocumentFragment, context: BluaRenderContext): void;
}

export interface BluaPluginErrorDetail {
  readonly plugin: string;
  /** Null when a hosted plugin module could not be loaded. */
  readonly commentId: string | null;
}
