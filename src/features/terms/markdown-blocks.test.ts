import legal from './bundled-legal.json';
import { markdownBlocks } from './markdown-blocks';

const SAMPLE = `Intro line one
continues here.

## Accuracy

Positions can be **wrong**. Check *every* source.

- First item
* Second [Mapbox](https://www.mapbox.com/legal/privacy) item
1. Numbered item

### Contact

[support@eratas.dev](mailto:support@eratas.dev)
`;

describe('markdownBlocks', () => {
  it('turns headings, paragraphs, bullets and links into plain blocks, a link shown by its label alone', () => {
    expect(markdownBlocks(SAMPLE)).toEqual([
      { kind: 'paragraph', text: 'Intro line one continues here.' },
      { kind: 'heading', text: 'Accuracy' },
      { kind: 'paragraph', text: 'Positions can be wrong. Check every source.' },
      { kind: 'bullet', text: 'First item' },
      {
        kind: 'bullet',
        text: 'Second Mapbox item',
        runs: [{ text: 'Second ' }, { text: 'Mapbox', url: 'https://www.mapbox.com/legal/privacy' }, { text: ' item' }],
      },
      { kind: 'bullet', text: 'Numbered item' },
      { kind: 'heading', text: 'Contact' },
      { kind: 'paragraph', text: 'support@eratas.dev', runs: [{ text: 'support@eratas.dev', url: 'mailto:support@eratas.dev' }] },
    ]);
  });

  it('handles #### headings, nested bullets and bare URLs', () => {
    expect(markdownBlocks('#### Deep\n\n  - nested\n\nSee https://rtap.app now')).toEqual([
      { kind: 'heading', text: 'Deep' },
      { kind: 'bullet', text: 'nested' },
      { kind: 'paragraph', text: 'See https://rtap.app now' },
    ]);
  });

  it('leaves no Markdown markers in the bundled Terms and Privacy', () => {
    for (const body of [legal.terms.body, legal.privacy.body]) {
      const blocks = markdownBlocks(body);
      expect(blocks.length).toBeGreaterThan(3);
      for (const b of blocks) {
        expect(b.text).not.toContain('**');
        expect(b.text).not.toContain('](');
        expect(b.text).not.toMatch(/^#/);
        expect(b.text.length).toBeGreaterThan(0);
      }
    }
  });
});
