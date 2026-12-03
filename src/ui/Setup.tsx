// The first screen: which video, who is labelling, which labels
// to start from, and where the picture comes from.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { clearAll, HANDLE_KEY, kept, keptText, keptVideos, sameFile, type Kept } from '../core/autosave';
import { loadFile, type LabelFile } from '../core/file';
import { checkHandle } from '../core/handle';
import { PROJECT, schemaAddress, TOOL } from '../core/project';
import { loadSchema, type Schema } from '../core/schema';
import { readRate } from '../core/time';
import { videoId, watchUrl } from '../core/youtube';
import { download } from './download';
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
  /** True when the link named a schema that is not RunItBack's. */
  otherSchema: boolean;
  source: Source;
  handle: string;
  /** The video's frame rate, when the link gives it (`fps=` in the address). */
  fps: number | null;
  /** Null starts a new, empty label file. */
  labels: Labels | null;
}

const params = new URLSearchParams(location.search);
// RunItBack, which hands out the links, can put the video's frame rate in them, since
// YouTube's player does not report it: ...&v=<video>&fps=60
const fpsText = params.get('fps');
const fpsGiven = fpsText === null ? null : readRate(fpsText);
/** The schema address a link names (`?schema=`), made complete; null when it names none. */
function schemaInLink(): string | null {
  const text = params.get('schema')?.trim();
  if (!text) return null;
  try {
    return new URL(text, location.href).href;
  } catch {
    return text;
  }
}
// The page says when the link's schema is not RunItBack's, since the classes are then not RunItBack's.
const otherSchema = (() => {
  try {
    const { address, overridden } = schemaAddress(schemaInLink());
    return overridden ? address : '';
  } catch {
    return params.get('schema') ?? '';
  }
})();
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const count = (file: LabelFile) => file.games.reduce((n, g) => n + g.labels.length, 0);

export function Setup({ onStart, notice }: { onStart: (start: Start) => void; notice: string }) {
  const [video, setVideo] = useState(params.get('v') ?? '');
  const [handle, setHandle] = useState(remembered(HANDLE_KEY));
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
  // Labelling from a downloaded copy is kept out of the way: most people label on YouTube. It is shown
  // when the labels chosen were made that way, or are gold (which YouTube mode refuses), or when asked for.
  const chosen = choice === 'kept' ? copy.kept?.file : choice === 'file' ? opened?.file : undefined;
  const madeLocally = !!chosen && (chosen.role === 'gold' || chosen.games.some((g) => g.mode === 'local'));
  const [asked, setAsked] = useState<boolean | null>(null); // null: the section was not opened or closed by hand
  const advanced = asked ?? madeLocally;
  // Other labels chosen: what was done by hand for the earlier ones no longer counts.
  useEffect(() => setAsked(null), [chosen]);

  /** Hand over the kept copy as a file, unchecked: the way out when it can no longer be opened. */
  function downloadKept() {
    const store = browserStore();
    const out = id && store ? keptText(store, id) : null;
    if (!out) return setError('There is no copy of this video kept in this browser.');
    download(out.name, out.text);
    setError('');
  }

  /** Forget everything this page keeps in the browser, and start the page again. */
  function clear() {
    const store = browserStore();
    const videos = store ? keptVideos(store) : [];
    let unsaved = 0;
    let unreadable = 0;
    for (const v of videos) {
      try {
        const k = store ? kept(store, v) : null;
        if (k && !k.inAFile && count(k.file) > 0) unsaved++;
      } catch {
        unreadable++;
      }
    }
    const copies = !store ? 'This browser\'s storage is turned off, so the page keeps nothing in it.'
      : videos.length === 0 ? 'No labels are kept in this browser.'
      : `This removes the labels kept in this browser for ${videos.length} video(s): ${videos.join(', ')}.`
        + (unsaved ? ` ${unsaved} of them hold labels that were never saved to a file: those labels will be lost.` : '')
        + (unreadable ? ` ${unreadable} of them cannot be opened; "Download the kept copy" can still save them first.` : '');
    const tabs = videos.length ? ' Another tab or window that is labelling keeps its labels on screen, but stops keeping a copy.' : '';
    if (!window.confirm(`${copies}${tabs}\n\nIt also forgets your handle and starts this page again. Label files you already downloaded are not touched.\n\nClear?`)) return;
    try {
      if (store) clearAll(store);
    } catch (e) {
      return setError(`The browser's storage could not be cleared: ${message(e)}`);
    }
    location.reload();
  }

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
    if (fpsText !== null && fpsGiven === null) return setError(`The link's frame rate, fps=${fpsText}, is not a frame rate. Ask RunItBack for a correct link, or remove it from the address.`);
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
      const { address, overridden } = schemaAddress(schemaInLink());
      let data: unknown;
      try {
        const response = await fetch(address);
        if (!response.ok) throw new Error(`the server answered ${response.status}`);
        data = await response.json();
      } catch (e) {
        throw new Error(`Could not load the list of classes from ${address}: ${message(e)}. Check your connection and try again.`);
      }
      const schema = loadSchema(data, address);
      remember(HANDLE_KEY, name);
      onStart({ schema, schemaUrl: address, otherSchema: overridden, source: pick(id), handle: name, fps: fpsGiven, labels });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  const command = id ? `yt-dlp -f "bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4]" -o "${id}.mp4" "${watchUrl(id)}"` : '';

  return (
    <main class="setup">
      <header class="brand">
        <img src="./icon-192.png" alt="" width="52" height="52" />
        <div>
          <h1>{TOOL}</h1>
          <p>
            Label a Super Smash Bros. Ultimate set for {PROJECT}: mark what is happening on screen, game by game.
            The video is never uploaded: it plays from YouTube, or from a file on your own disk.
          </p>
        </div>
      </header>
      {otherSchema && <p class="error" role="note">This link uses a schema that is not {PROJECT}'s: {otherSchema}. Labels made with it may not be accepted by {PROJECT}.</p>}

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
        {(copy.kept || copy.error) && (
          <p class="rescue">
            <button type="button" onClick={downloadKept}>Download the kept copy</button>
            <small>
              Saves the copy's labels as {id}.json without opening or checking them. Use it when the copy cannot be opened:
              the file can be corrected and opened again with "Open a label file". The copy in the browser is not changed.
            </small>
          </p>
        )}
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
          <button class="primary" disabled={busy} onClick={() => start((vid) => ({ kind: 'youtube', id: vid }))}>Label on YouTube</button>
        </section>
        <details class="advanced" open={advanced} onToggle={(e) => { if (e.currentTarget.open !== advanced) setAsked(e.currentTarget.open); }}>
          <summary>Advanced: label from a downloaded copy</summary>
          <p>Download the video yourself, then open the file here. It stays on your computer. A gold file can only be opened this way.</p>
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
        </details>
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      <footer class="clear">
        <button type="button" class="quiet" disabled={busy} onClick={clear}>Clear</button>
        <small>Starts this page again and forgets what it keeps in this browser: your handle and every kept copy of labels.</small>
      </footer>
    </main>
  );
}
