/** A piece of a block's text; `url` makes it a link (shown by its label alone, tapped to open). */
export type Run = { text: string; url?: string };

/** `text` is the whole block, plain. `runs` is there only when the block holds a link: the same text, in pieces. */
export type Block = { kind: 'heading' | 'paragraph' | 'bullet'; text: string; runs?: Run[] };

const HEADING = /^#{1,6}\s+(.*)$/;
const BULLET = /^\s*(?:[-*]|\d+\.)\s+(.*)$/;
const LINK = /\[([^\]]*)\]\(([^)]*)\)/g;

function plain(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

function block(kind: Block['kind'], source: string): Block {
  const runs: Run[] = [];
  let at = 0;
  for (const m of source.matchAll(LINK)) {
    if (m.index > at) runs.push({ text: plain(source.slice(at, m.index)) });
    runs.push({ text: plain(m[1]), url: m[2] });
    at = m.index + m[0].length;
  }
  if (at < source.length) runs.push({ text: plain(source.slice(at)) });
  const hasLink = runs.some((r) => r.url);
  // Trim the block's ends only (inner spaces sit between a link and its neighbours).
  if (runs.length > 0) {
    runs[0] = { ...runs[0], text: runs[0].text.trimStart() };
    const last = runs.length - 1;
    runs[last] = { ...runs[last], text: runs[last].text.trimEnd() };
  }
  const kept = runs.filter((r) => r.text !== '' || r.url);
  const text = kept.map((r) => r.text).join('');
  return hasLink ? { kind, text, runs: kept } : { kind, text };
}

// A tiny Markdown reader for the Terms and Privacy bodies, so they can be shown
// offline as plain text blocks.
export function markdownBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length > 0) blocks.push(block('paragraph', para.join(' ')));
    para = [];
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = HEADING.exec(line);
    const bullet = BULLET.exec(raw);
    if (line === '') flush();
    else if (heading) {
      flush();
      blocks.push(block('heading', heading[1]));
    } else if (bullet) {
      flush();
      blocks.push(block('bullet', bullet[1]));
    } else para.push(line);
  }
  flush();
  return blocks;
}
