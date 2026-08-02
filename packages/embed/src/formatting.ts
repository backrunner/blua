export type BluaDraftFormat = 'bold' | 'italic' | 'code' | 'link';

export interface BluaFormattedDraft {
  readonly value: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
}

const formatAffixes: Record<Exclude<BluaDraftFormat, 'link'>, readonly [string, string, string]> = {
  bold: ['**', '**', 'bold text'],
  italic: ['_', '_', 'italic text'],
  code: ['`', '`', 'code'],
};

export function formatDraft(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  format: BluaDraftFormat,
): BluaFormattedDraft {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const selected = value.slice(start, end);

  if (format === 'link') {
    const label = selected || 'link text';
    const insertion = `[${label}](https://)`;
    const urlStart = start + label.length + 3;
    return {
      value: `${value.slice(0, start)}${insertion}${value.slice(end)}`,
      selectionStart: urlStart,
      selectionEnd: urlStart + 8,
    };
  }

  const [prefix, suffix, placeholder] = formatAffixes[format];
  const content = selected || placeholder;
  const insertion = `${prefix}${content}${suffix}`;
  const contentStart = start + prefix.length;

  return {
    value: `${value.slice(0, start)}${insertion}${value.slice(end)}`,
    selectionStart: contentStart,
    selectionEnd: contentStart + content.length,
  };
}
