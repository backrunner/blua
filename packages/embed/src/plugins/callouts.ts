import type { BluaRenderPlugin } from '../plugins.js';

const titles = {
  NOTE: ['Note', '备注', 'メモ'],
  TIP: ['Tip', '提示', 'ヒント'],
  IMPORTANT: ['Important', '重要', '重要'],
  WARNING: ['Warning', '警告', '警告'],
  CAUTION: ['Caution', '注意', '注意'],
} as const;

/** Render a Markdown quote beginning with a standalone [!NOTE], [!TIP], etc. */
export const calloutsPlugin: BluaRenderPlugin = {
  name: 'callouts',
  enhance(body, { locale }) {
    const language = locale.toLowerCase().split(/[-_]/)[0];
    for (const paragraph of body.querySelectorAll('blockquote > p:first-child')) {
      const marker = paragraph.firstChild;
      if (marker?.nodeType !== Node.TEXT_NODE) continue;
      const match = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i.exec(
        marker.textContent?.trim() ?? '',
      );
      if (!match?.[1]) continue;
      const lineBreak = marker.nextSibling;
      if (lineBreak && lineBreak.nodeName !== 'BR') continue;
      const kind = match[1].toUpperCase() as keyof typeof titles;
      const title = body.ownerDocument.createElement('strong');
      title.part.add('callout-title');
      title.textContent = titles[kind][language === 'zh' ? 1 : language === 'ja' ? 2 : 0];
      paragraph.parentElement?.part.add('callout', 'callout-' + kind.toLowerCase());
      paragraph.before(title);
      marker.remove();
      lineBreak?.remove();
    }
  },
};
