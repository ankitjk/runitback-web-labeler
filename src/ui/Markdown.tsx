// Shows a schema's Markdown. It builds elements from the parsed blocks and
// never sets HTML text, so nothing in a schema can become a tag or a script.
import { markdown, type Inline } from '../core/markdown';

function Spans({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p) =>
        p.type === 'bold' ? <strong>{p.text}</strong> : p.type === 'italic' ? <em>{p.text}</em> : p.type === 'code' ? <code>{p.text}</code> : p.text,
      )}
    </>
  );
}

export function Markdown({ source }: { source: string }) {
  return (
    <div class="markdown">
      {markdown(source).map((b) => {
        if (b.type === 'heading') return <h4><Spans parts={b.inline} /></h4>;
        if (b.type === 'paragraph') return <p><Spans parts={b.inline} /></p>;
        const items = b.items.map((item) => <li><Spans parts={item} /></li>);
        return b.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
      })}
    </div>
  );
}
