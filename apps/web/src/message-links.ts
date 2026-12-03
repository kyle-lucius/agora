export type MessageLink = { start: number; end: number; href: string };

const linkPattern = /(?<![\p{Script=Latin}\p{N}\p{M}_@./+\\-])(?:https?:\/\/(?!\/)|www\.)[^\s\p{Cc}<>"'`“”‘’«»〈〉《》「」『』【】（）。，、；：！？\\]+/giu;

function trimLink(candidate: string) {
  // Keep balanced delimiters in the URL, such as a Wikipedia title or an IPv6 address.
  const parentheses = (candidate.match(/\(/g)?.length ?? 0) - (candidate.match(/\)/g)?.length ?? 0);
  const brackets = (candidate.match(/\[/g)?.length ?? 0) - (candidate.match(/\]/g)?.length ?? 0);
  let unmatchedParentheses = Math.max(0, -parentheses);
  let unmatchedBrackets = Math.max(0, -brackets);
  let end = candidate.length;
  while (end > 0) {
    const last = candidate[end - 1];
    if (/[.,;:!?]/.test(last)) end--;
    else if (last === ')' && unmatchedParentheses > 0) { unmatchedParentheses--; end--; }
    else if (last === ']' && unmatchedBrackets > 0) { unmatchedBrackets--; end--; }
    else break;
  }
  return candidate.slice(0, end);
}

export function findMessageLinks(text: string): MessageLink[] {
  const links: MessageLink[] = [];
  for (const { 0: candidate, index: start } of text.matchAll(linkPattern)) {
    const label = trimLink(candidate);
    if (/^www\.(?:[/:?#]|$)/i.test(label)) continue;
    const url = URL.parse(/^www\./i.test(label) ? `https://${label}` : label);
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) continue;
    links.push({ start, end: start + label.length, href: url.href });
  }
  return links;
}
