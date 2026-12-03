import type { Mention } from './protocol';

export const markdownButtons = [
  { format: 'bold', label: 'markdownBold', symbol: 'B' },
  { format: 'italic', label: 'markdownItalic', symbol: 'I' },
  { format: 'strike', label: 'markdownStrike', symbol: 'S' },
  { format: 'heading', label: 'markdownHeading', symbol: 'H' },
  { format: 'quote', label: 'markdownQuote', symbol: '❯' },
  { format: 'list', label: 'markdownList', symbol: '•' },
  { format: 'ordered', label: 'markdownOrdered', symbol: '1.' },
  { format: 'code', label: 'markdownCode', symbol: '</>' },
  { format: 'link', label: 'markdownLink', symbol: '↗' },
] as const;

export type MarkdownFormat = (typeof markdownButtons)[number]['format'];

export function formatMarkdown(text: string, mentions: Mention[], start: number, end: number, format: MarkdownFormat) {
  const edits: { at: number; value: string }[] = [];
  let selection: [number, number];
  if (format === 'heading' || format === 'quote' || format === 'list' || format === 'ordered') {
    const lineStart = text.slice(0, start).lastIndexOf('\n') + 1;
    const lines = text.slice(lineStart, end).replace(/\n$/, '').split('\n');
    let at = lineStart;
    for (const [index, line] of lines.entries()) {
      const prefix = { heading: '## ', quote: '> ', list: '- ', ordered: `${index + 1}. ` }[format];
      edits.push({ at, value: prefix });
      at += line.length + 1;
    }
    selection = [start + edits[0].value.length, end + edits.reduce((size, edit) => size + edit.value.length, 0)];
  } else {
    const selected = text.slice(start, end);
    const multilineCode = format === 'code' && selected.includes('\n');
    const delimiter = format === 'code'
      ? '`'.repeat(Math.max(multilineCode ? 3 : 1, ...Array.from(selected.matchAll(/`+/g), match => match[0].length + 1))) : '';
    const [left, right] = {
      bold: ['**', '**'], italic: ['*', '*'], strike: ['~~', '~~'], link: ['[', '](https://)'],
      code: multilineCode ? [`${start > 0 && text[start - 1] !== '\n' ? '\n' : ''}${delimiter}\n`, `\n${delimiter}${end < text.length && text[end] !== '\n' ? '\n' : ''}`]
        : [delimiter, delimiter],
    }[format];
    edits.push({ at: start, value: left }, { at: end, value: right });
    selection = format === 'link' && start !== end ? [end + 3, end + 11] : [start + left.length, end + left.length];
  }
  // Insert at the selection boundaries so an intact mention keeps its identity.
  const shifted = mentions.flatMap(mention => {
    if (edits.some(({ at }) => at > mention.start && at < mention.end)) return [];
    return [{ ...mention,
      start: mention.start + edits.reduce((size, edit) => size + (edit.at <= mention.start ? edit.value.length : 0), 0),
      end: mention.end + edits.reduce((size, edit) => size + (edit.at < mention.end ? edit.value.length : 0), 0),
    }];
  });
  let formatted = text;
  for (const { at, value } of edits.reverse()) formatted = formatted.slice(0, at) + value + formatted.slice(at);
  return { text: formatted, mentions: shifted, selection };
}
