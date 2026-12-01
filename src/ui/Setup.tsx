// The first screen: which schema, which video, and where the picture comes from.
import { useState } from 'preact/hooks';
import { loadSchema, type Schema } from '../core/schema';
import { videoId, watchUrl } from '../core/youtube';

export type Source = { kind: 'youtube'; id: string } | { kind: 'local'; id: string; file: Blob | string };
export interface Start {
  schema: Schema;
  schemaUrl: string;
  source: Source;
}

const params = new URLSearchParams(location.search);
const remembered = (key: string) => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};

export function Setup({ onStart, notice }: { onStart: (start: Start) => void; notice: string }) {
  const [schemaUrl, setSchemaUrl] = useState(params.get('schema') ?? remembered('schema'));
  const [video, setVideo] = useState(params.get('v') ?? '');
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);
  const id = videoId(video);

  async function start(pick: (id: string) => Source) {
    setError('');
    if (!id) return setError('Paste the address of the YouTube video first, for example https://www.youtube.com/watch?v=…');
    if (!schemaUrl.trim()) return setError('Enter the address of the schema file. The project you are labelling for gives you this.');
    setBusy(true);
    try {
      const address = new URL(schemaUrl.trim(), location.href).href;
      if (!/^https?:\/\//i.test(address)) throw new Error('The schema address must start with http:// or https://');
      let data: unknown;
      try {
        const response = await fetch(address);
        if (!response.ok) throw new Error(`the server answered ${response.status}`);
        data = await response.json();
      } catch (e) {
        throw new Error(`Could not load the schema from ${address}: ${e instanceof Error ? e.message : e}`);
      }
      const schema = loadSchema(data, address);
      try {
        localStorage.setItem('schema', schemaUrl.trim());
      } catch {
        // Remembering the address is a convenience only.
      }
      onStart({ schema, schemaUrl: address, source: pick(id) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const command = id ? `yt-dlp -f "bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4]" -o "${id}.mp4" "${watchUrl(id)}"` : '';

  return (
    <main class="setup">
      <h1>web-labeler</h1>
      <p>Label a video by marking time segments with classes. The video is never uploaded: it plays from YouTube, or from a file on your own disk.</p>

      <label>
        Schema address
        <input type="url" value={schemaUrl} onInput={(e) => setSchemaUrl(e.currentTarget.value)} placeholder="https://…/schema.json" />
        <small>The project you are labelling for gives you this. It lists the classes and their keys.</small>
      </label>

      <label>
        YouTube video
        <input type="text" value={video} onInput={(e) => setVideo(e.currentTarget.value)} placeholder="https://www.youtube.com/watch?v=…" />
        <small>{video && !id ? 'This does not look like a YouTube address.' : id ? `Video id: ${id}` : 'The label file is named after the video.'}</small>
      </label>

      <div class="choices">
        <section>
          <h2>Play from YouTube</h2>
          <p>Nothing to download. YouTube chooses the picture quality.</p>
          <button disabled={busy} onClick={() => start((vid) => ({ kind: 'youtube', id: vid }))}>Label on YouTube</button>
        </section>
        <section>
          <h2>Open a downloaded copy</h2>
          <p>Download the video yourself, then open the file here. It stays on your computer.</p>
          {command && <pre>{command}</pre>}
          <label class="file">
            <input
              type="file"
              accept="video/*"
              disabled={busy}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                if (file) void start((vid) => ({ kind: 'local', id: vid, file }));
              }}
            />
          </label>
        </section>
      </div>
      {error && <p class="error" role="alert">{error}</p>}
    </main>
  );
}
