// Note markdown → plain text that reads well where markdown can't be rendered
// (home-screen widgets, previews). Checklists become ☐/☑, bullets become •,
// headings/emphasis/links/images lose their syntax. Pure — no React, no I/O.

const H = '[ \\t]*'; // horizontal space only, so blank lines survive

export function notePlainText(md: string): string {
  return (md ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(new RegExp(`^${H}[-*]${H}\\[(x|X)\\]${H}`, 'gm'), '☑ ')
    .replace(new RegExp(`^${H}[-*]${H}\\[ ?\\]${H}`, 'gm'), '☐ ')
    .replace(new RegExp(`^${H}#{1,6}[ \\t]+`, 'gm'), '')
    .replace(new RegExp(`^(${H})[-*+][ \\t]+`, 'gm'), '$1• ')
    .replace(new RegExp(`^${H}>[ \\t]?`, 'gm'), '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^*\w])\*(?![\s*])([^*\n]+?)\*(?!\*)/g, '$1$2')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The first line with text, for one-line previews. */
export function noteFirstLine(md: string): string {
  return notePlainText(md).split('\n').find(l => l.trim()) ?? '';
}
