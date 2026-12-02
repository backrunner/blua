'use client';
import { createElement, useCallback, useEffect, useRef, type HTMLAttributes } from 'react';
import type { BluaComments as CommentsElement } from '../blua-comments.js';
import { renderBluaFallback } from '../ssr.js';
import { attributes, configureElement, registerWhenNear, type CommentProps } from './props.js';
type ReactCommentProps = CommentProps &
  Pick<HTMLAttributes<CommentsElement>, 'id' | 'className' | 'style'>;

export function BluaComments(props: ReactCommentProps) {
  const element = useRef<CommentsElement | null>(null);
  const ref = useCallback(
    (node: CommentsElement | null) => {
      element.current = node;
      if (node) configureElement(node, props.plugins, props.themeTokens);
    },
    [props.plugins, props.themeTokens],
  );
  useEffect(() => {
    if (element.current) return registerWhenNear(element.current);
    return undefined;
  }, [props.endpoint, props.siteKey, props.pageKey]);
  return createElement('blua-comments', {
    ...attributes(props),
    ...(props.id !== undefined ? { id: props.id } : {}),
    ...(props.className !== undefined ? { class: props.className } : {}),
    ...(props.style !== undefined ? { style: props.style } : {}),
    ref,
    key: JSON.stringify([props.endpoint, props.siteKey, props.pageKey]),
    ...(props.bootstrap
      ? {
          dangerouslySetInnerHTML: {
            __html: renderBluaFallback(props.bootstrap, props.locale, props.endpoint),
          },
        }
      : {}),
  });
}
