/**
 * The little markdown that episode and show descriptions carry (RPP #2214): bold, italic, headings and links.
 * Descriptions may already be HTML, so this only adds markup and never escapes; bind the result with `[innerHTML]`,
 * which Angular sanitises. Tags and web addresses are left as they are.
 */
const PROTECTED = /<a\b[^>]*>[\s\S]*?<\/a>|<[^>]*>|\[[^\]\n]+\]\(https?:\/\/[^\s()<>"']+\)|https?:\/\/[^\s<>"'*]+/gi;
const MARKDOWN_LINK = /^\[([^\]\n]+)\]\((https?:\/\/[^\s()<>"']+)\)$/i;

/** What may stand beside an emphasis marker: the ends, space, punctuation, or a protected part (`\u0000`). */
const BEFORE = '(^|[\\s(\\[{"\'“‘\\u2013\\u2014\\u0000-])';
const AFTER = '(?=$|[\\s.,;:!?)\\]}"\'”’\\u2013\\u2014\\u0000-])';

const BOLD_STARS = new RegExp(`${BEFORE}\\*\\*(?=[^\\s*])([^\\n]*?[^\\s*])\\*\\*${AFTER}`, 'g');
const BOLD_UNDERSCORES = new RegExp(`${BEFORE}__(?=[^\\s_])([^\\n]*?[^\\s_])__${AFTER}`, 'g');
const ITALIC = new RegExp(`${BEFORE}\\*(?=[^\\s*])([^*\\n]*?[^\\s*])\\*${AFTER}`, 'g');
const HEADING = /^[ \t]*#{1,6}[ \t]+(\S[^\n]*?)[ \t]*$/gm;

function emphasise(text: string): string {
  return text
    .replace(HEADING, '<strong>$1</strong>')
    .replace(BOLD_STARS, '$1<strong>$2</strong>')
    .replace(BOLD_UNDERSCORES, '$1<strong>$2</strong>')
    .replace(ITALIC, '$1<em>$2</em>');
}

export function markdownToHtml(value: string | null | undefined): string | null | undefined {
  if (!value) {
    return value;
  }
  // The type is only a promise about API data. A throw here aborts change detection for the rest of the page.
  const text = String(value);
  const kept: string[] = [];
  const masked = text.replace(PROTECTED, part => {
    const link = MARKDOWN_LINK.exec(part);
    kept.push(link
      ? `<a href="${link[2]}" target="_blank" rel="noopener noreferrer">${emphasise(link[1])}</a>`
      : part);
    return `\u0000${kept.length - 1}\u0000`;
  });
  return emphasise(masked).replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
}
