import { useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import type { Element, ElementContent, Root } from 'hast';
import 'katex/dist/katex.min.css';
import { findMessageLinks } from './message-links';
import { textMentions, type CachedMessage } from './messages';
import { allMentionID } from './protocol';

const markdownPlugins = [remarkGfm, remarkMath];

function MarkdownImage({ src, alt, title }: { src?: string; alt?: string; title?: string }) {
  const [failed, setFailed] = useState<string>();
  if (!src || src === failed) return alt;
  return <img className="markdown-image" src={src} alt={alt ?? ''} title={title}
    loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(src)} />;
}

export default function MarkdownMessage({ message, self }: { message: CachedMessage; self: string }) {
  const mentions = textMentions(message.text, message.mentions ?? []);
  // The Host prepends a reply mention. Give the Markdown body its own first line.
  const replyMention = message.reply_to && mentions[0]?.start === 0 ? mentions.shift() : undefined;
  const bodyStart = replyMention ? replyMention.end + 1 : 0;
  const marker = `\uE100${crypto.getRandomValues(new Uint32Array(2)).join('x')}x`;
  const marks = mentions.map(({ id, start, end }) => ({
    type: 'element', tagName: id === self || id === allMentionID ? 'mark' : 'strong',
    properties: { className: ['mention'] }, children: [{ type: 'text', value: message.text.slice(start, end) }],
  } satisfies ElementContent));
  let offset = bodyStart;
  let source = '';
  for (const [index, mention] of mentions.entries()) {
    source += message.text.slice(offset, mention.start) + marker + index + '\uE101';
    offset = mention.end;
  }
  source += message.text.slice(offset);

  function enhance() {
    function visit(parent: Root | Element, linkify: boolean) {
      for (let index = parent.children.length - 1; index >= 0; index--) {
        const child = parent.children[index];
        if (child.type === 'element') {
          visit(child, linkify && !['a', 'code', 'pre'].includes(child.tagName));
        }
        if (child.type !== 'text') continue;
        const pattern = new RegExp(`${marker}(\\d+)\uE101`, 'g');
        const parts: ElementContent[] = [];
        let end = 0;
        for (const match of child.value.matchAll(pattern)) {
          const mark = marks[Number(match[1])];
          if (!mark) continue;
          parts.push(...linkText(child.value.slice(end, match.index), linkify), mark);
          end = match.index + match[0].length;
        }
        parts.push(...linkText(child.value.slice(end), linkify));
        parent.children.splice(index, 1, ...parts);
      }
    }
    return (tree: Root) => visit(tree, true);
  }

  return <div className="markdown-message copyable">
    {replyMention && <div className="markdown-reply-mention">
      {replyMention.id === self ? <mark className="mention">{message.text.slice(0, replyMention.end)}</mark>
        : <strong className="mention">{message.text.slice(0, replyMention.end)}</strong>}
    </div>}
    <Markdown remarkPlugins={markdownPlugins}
      rehypePlugins={[enhance, [rehypeKatex, { trust: false, maxSize: 16, maxExpand: 200 }]]}
      urlTransform={url => {
        const parsed = URL.parse(url);
        return parsed && ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password &&
          !parsed.href.includes(encodeURIComponent(marker)) ? parsed.href : '';
      }}
      components={{
        a: ({ href, children }) => href ? <a className="message-link" href={href} target="_blank" rel="noopener noreferrer">{children}</a> : children,
        img: ({ src, alt, title }) => <MarkdownImage src={typeof src === 'string' ? src : undefined} alt={alt} title={title} />,
      }}>{source}</Markdown>
  </div>;
}

function linkText(text: string, linkify: boolean): ElementContent[] {
  if (!text) return [];
  const parts: ElementContent[] = [];
  let end = 0;
  for (const link of linkify ? findMessageLinks(text) : []) {
    parts.push({ type: 'text', value: text.slice(end, link.start) }, {
      type: 'element', tagName: 'a', properties: { href: link.href }, children: [{ type: 'text', value: text.slice(link.start, link.end) }],
    });
    end = link.end;
  }
  parts.push({ type: 'text', value: text.slice(end) });
  return parts;
}
