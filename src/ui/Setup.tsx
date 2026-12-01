// The first screen: which schema, which video, who is labelling, which labels
// to start from, and where the picture comes from.
import { useMemo, useState } from 'preact/hooks';
import { kept, sameFile, type Kept } from '../core/autosave';
import { loadFile, type LabelFile } from '../core/file';
import { checkHandle } from '../core/handle';
import { loadSchema, type Schema } from '../core/schema';
import { readRate } from '../core/time';
import { videoId, watchUrl } from '../core/youtube';
import { browserStore, remember, remembered } from './storage';

export type Source = { kind: 'youtube'; id: string } | { kind: 'local'; id: string; file: Blob | string };
/** The labels to start from. `name` is what error messages call them. */
export interface Labels {
  file: LabelFile;
  name: string;
  /** True when these exact labels were already downloaded as a file, or came from one. */
  inAFile: boolean;
}
export interface Start {
  schema: Schema;
  schemaUrl: string;
  source: Source;
  handle: string;
  /** The video's frame rate, when the project's link gives it (`fps=` in the address). */
  fps: number | null;
  /** Null starts a new, empty label file. */
  labels: Labels | null;
}

const params = new URLSearchParams(location.search);
// A project that hands out links can put the video's frame rate in them, since
// YouTube's player does not report it: ...&v=<video>&fps=60
const fpsText = params.get('fps');
const fpsGiven = fpsText === null ? null : readRate(fpsText);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const count = (file: LabelFile) => file.games.reduce((n, g) => n + g.labels.length, 0);

export function Setup({ onStart, notice }: { onStart: (start: Start) => void; notice: string }) {
  const [schemaUrl, setSchemaUrl] = useState(params.get('schema') ?? remembered('web-labeler:schema'));
  const [video, setVideo] = useState(params.get('v') ?? '');
  const [handle, setHandle] = useState(remembered('web-labeler:handle'));
  const [opened, setOpened] = useState<Labels | null>(null);
  const [from, setFrom] = useState<'kept' | 'file' | 'new' | null>(null); // null: not chosen yet
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);
  const id = videoId(video);

  // The copy of this video's labels kept in this browser, if there is one.
  const copy = useMemo((): { kept: Kept | null; error: string } => {
    const store = browserStore();
    if (!id || !store) return { kept: null, error: '' };
    try {
      return { kept: kept(store, id), error: '' };
    } catch (e) {
      return { kept: null, error: message(e) };
    }
  }, [id]);
  // What will be used when nothing was chosen: the kept copy if there is one, else an opened file, else a new file.
  const choice = from ?? (copy.kept ? 'kept' : opened ? 'file' : 'new');

  async function openLabels(file: File) {
    setError('');
    try {
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error(`${file.name}: this is not a JSON file`);
      }
      const labels = loadFile(data, file.name);
      setOpened({ file: labels, name: file.name, inAFile: true });
      setFrom('file');
      if (!video.trim()) setVideo(watchUrl(labels.video_id));
    } catch (e) {
      setOpened(null);
      setError(message(e));
    }
  }

  async function start(pick: (id: string) => Source) {
    setError('');
    if (!id) return setError('Paste the address of the YouTube video first, for example https://www.youtube.com/watch?v=…');
    if (fpsText !== null && fpsGiven === null) return setError(`The link's frame rate, fps=${fpsText}, is not a frame rate. Ask the project for a correct link, or remove it from the address.`);
    if (!schemaUrl.trim()) return setError('Enter the address of the schema file. The project you are labelling for gives you this.');
    let name: string;
    try {
      name = checkHandle(handle);
    } catch (e) {
      return setError(message(e));
    }
    if (copy.error && choice !== 'kept') {
      // A damaged copy is not dropped silently: the person decides.
      if (!window.confirm(`${copy.error}\n\nIt cannot be opened, and it will be replaced when you make a change. Go on?`)) return;
    }
    let labels: Labels | null = null;
    if (choice === 'kept') {
      if (!copy.kept) return setError(copy.error || 'There is no copy of this video kept in this browser.');
      labels = { file: copy.kept.file, name: `the copy of ${id} kept in this browser`, inAFile: copy.kept.inAFile };
    } else {
      if (choice === 'file') {
        if (!opened) return setError('Choose the label file to open, or pick another way to start.');
        labels = opened;
      }
      // The copy is replaced by the first change. Ask, unless it holds nothing more than what is being opened.
      const held = copy.kept && count(copy.kept.file) > 0 && !(labels && sameFile(labels.file, copy.kept.file)) ? copy.kept : null;
      const what = held?.inAFile ? 'that differ from what you are opening (a download of them was started earlier)' : 'that were never saved to a file';
      if (held && !window.confirm(`This browser holds ${count(held.file)} label(s) for this video ${what}. They will be replaced when you make a change. Go on?`)) return;
    }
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
        throw new Error(`Could not load the schema from ${address}: ${message(e)}`);
      }
      const schema = loadSchema(data, address);
      remember('web-labeler:schema', schemaUrl.trim());
      remember('web-labeler:handle', name);
      onStart({ schema, schemaUrl: address, source: pick(id), handle: name, fps: fpsGiven, labels });
    } catch (e) {
      setError(message(e));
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
        <small>{video && !id ? 'This does not look like a YouTube address.' : id ? `Video id: ${id}. The label file will be ${id}.json.${fpsGiven ? ` Frame rate from the link: ${Math.round(fpsGiven * 1000) / 1000}.` : ''}` : 'The label file is named after the video.'}</small>
      </label>

      <label>
        Your handle
        <input type="text" value={handle} onInput={(e) => setHandle(e.currentTarget.value)} placeholder="a made-up name" autocomplete="off" />
        <small>Written into the label file on what you label. Label files are public: do not use your real name or an email address.</small>
      </label>

      <fieldset class="labels">
        <legend>Labels to start from</legend>
        {copy.kept && (
          <label>
            <input type="radio" name="from" checked={choice === 'kept'} onChange={() => setFrom('kept')} />
            Continue the copy kept in this browser: {count(copy.kept.file)} label(s), last changed {new Date(copy.kept.keptAt).toLocaleString()}
            {copy.kept.inAFile ? ' (also downloaded as a file)' : ' (never saved to a file)'}
          </label>
        )}
        {copy.error && <p class="error">{copy.error}</p>}
        <label>
          <input type="radio" name="from" checked={choice === 'file'} onChange={() => setFrom('file')} />
          Open a label file:{' '}
          <input
            type="file" accept=".json,application/json" disabled={busy}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void openLabels(file);
            }}
          />
          {opened && <small>{opened.name}: {count(opened.file)} label(s) for video {opened.file.video_id}</small>}
        </label>
        <label>
          <input type="radio" name="from" checked={choice === 'new'} onChange={() => setFrom('new')} />
          Start a new, empty file
        </label>
      </fieldset>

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
            The video file:{' '}
            <input
              type="file"
              accept="video/*"
              disabled={busy}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = ''; // so choosing the same file again after an error starts again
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
