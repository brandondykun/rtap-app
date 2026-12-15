export type Block = { kind: 'heading' | 'paragraph' | 'bullet'; text: string };

const HEADING = /^#{1,6}\s+(.*)$/;
const BULLET = /^\s*(?:[-*]|\d+\.)\s+(.*)$/;

function inline(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\(([^)]*)\)/g, '$1 ($2)')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

// A tiny Markdown reader for the Terms and Privacy bodies, so they can be shown
// offline as plain text blocks.
export function markdownBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length > 0) blocks.push({ kind: 'paragraph', text: inline(para.join(' ')) });
    para = [];
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = HEADING.exec(line);
    const bullet = BULLET.exec(raw);
    if (line === '') flush();
    else if (heading) {
      flush();
      blocks.push({ kind: 'heading', text: inline(heading[1]) });
    } else if (bullet) {
      flush();
      blocks.push({ kind: 'bullet', text: inline(bullet[1]) });
    } else para.push(line);
  }
  flush();
  return blocks;
}
