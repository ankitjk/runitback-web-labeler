import { describe, expect, it } from 'vitest';
import { markdown } from './markdown';

describe('reading Markdown', () => {
  it('reads headings, paragraphs, lists and marked-up words', () => {
    expect(markdown('## Terms\n\n- **Pan**: anything on\n  the hob.\n- `idle` is *not* work\n\nOne line\nand the next.\n\n1. first\n2. second')).toEqual([
      { type: 'heading', level: 2, inline: [{ type: 'text', text: 'Terms' }] },
      { type: 'list', ordered: false, items: [
        [{ type: 'bold', text: 'Pan' }, { type: 'text', text: ': anything on the hob.' }],
        [{ type: 'code', text: 'idle' }, { type: 'text', text: ' is ' }, { type: 'italic', text: 'not' }, { type: 'text', text: ' work' }],
      ] },
      { type: 'paragraph', inline: [{ type: 'text', text: 'One line and the next.' }] },
      { type: 'list', ordered: true, items: [[{ type: 'text', text: 'first' }], [{ type: 'text', text: 'second' }]] },
    ]);
  });

  it('keeps HTML and links as the text they are', () => {
    const blocks = markdown('<script>alert(1)</script> [x](javascript:alert(1)) <img src=x onerror=alert(1)>');
    expect(blocks).toEqual([{ type: 'paragraph', inline: [{ type: 'text', text: '<script>alert(1)</script> [x](javascript:alert(1)) <img src=x onerror=alert(1)>' }] }]);
  });
});
