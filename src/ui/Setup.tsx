// The first screen. It is written for someone who has never used the tool: continue a video you
// already started with one click, or paste a YouTube address and start. Everything else (opening
// a label file, labelling from a downloaded copy) is under "Advanced".
import { useEffect, useState } from 'preact/hooks';
import { clearAll, TYPED_HANDLE_KEY, kept, keptText, keptVideos, sameFile, type Kept } from '../core/autosave';
import { loadFile, type LabelFile } from '../core/file';
import { checkHandle } from '../core/handle';
import { PROJECT, schemaAddress, TOOL } from '../core/project';
import { loadSchema, type Schema } from '../core/schema';
import { readRate } from '../core/time';
import { benchmarkVideoIds, blockedReasons, loadVideoList } from '../core/videos';
import { bareId, videoId, watchUrl } from '../core/youtube';
import { download } from './download';
import { Guide } from './Guide';
import { receiver, refusalFor, signedIn, signInWithDiscord, signOut, videosUrl, type SignedIn } from './send';
import { browserStore, remember, remembered } from './storage';

export type Source = { kind: 'youtube'; id: string } | { kind: 'local'; id: string; file: Blob | string };
/** The labels to start from. `name` is what error messages call them. */
export interface Labels {
  file: LabelFile;
  name: string;
  /** True when these exact labels were already downloaded as a file, or came from one. */
  inAFile: boolean;
  /** True when these are the labels of the copy kept in this browser. */
  fromKept?: boolean;
}
export interface Start {
  schema: Schema;
  schemaUrl: string;
  /** True when the link named a schema that is not RunItBack's. */
  otherSchema: boolean;
  source: Source;
  /** The handle written into the labels: the code from the Discord sign-in when signing in is required, else a name the person chose. */
  handle: string;
  /** The pass from the Discord sign-in, which sends labels to the project. Null when the page has no receiving program. */
  pass: string | null;
  /** The video's frame rate, when the link gives it (`fps=` in the address), now or when the kept copy was made. */
  fps: number | null;
  /** True when that rate is not in this link: it was remembered beside the kept copy from the link the copy was started with. */
  fpsRemembered: boolean;
  /** The video's title, when a copy kept earlier has it. */
  title: string | null;
  /** The videos RunItBack is measured on, from its list: its import never takes one as training. */
  benchmarkVideoIds: string[];
  /** Null starts a new, empty label file. */
  labels: Labels | null;
}

const params = new URLSearchParams(location.search);
// RunItBack, which hands out the links, can put the video and its frame rate in them, since
// YouTube's player does not report the rate: ...?v=<video>&fps=60
const linkVideo = params.get('v')?.trim() ?? '';
/** The video the link names, as an id; null when it names none. */
const linkId = bareId(linkVideo) ? linkVideo : videoId(linkVideo);
const fpsText = params.get('fps');
const fpsGiven = fpsText === null ? null : readRate(fpsText);
/** True when the link's frame rate is about this video: the one the link names, or any when it names none. */
const linkRateIsFor = (id: string) => fpsText !== null && (linkVideo === '' || linkId === id);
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
const keptName = (id: string) => `the copy of ${id} kept in this browser`;
/** Labels made from a downloaded copy, or gold: YouTube mode is not the way to continue them (gold is refused there). */
const needsVideoFile = (file: LabelFile) => file.role === 'gold' || file.games.some((g) => g.mode === 'local');

/** A video with a copy kept in this browser: the copy, or why it cannot be opened. */
type Copy = { id: string; kept: Kept; error: '' } | { id: string; kept: null; error: string };

function keptCopies(): Copy[] {
  const store = browserStore();
  if (!store) return [];
  let ids: string[];
  try {
    ids = keptVideos(store);
  } catch {
    return [];
  }
  const copies = ids.flatMap((id): Copy[] => {
    try {
      const k = kept(store, id);
      return k ? [{ id, kept: k, error: '' }] : [];
    } catch (e) {
      return [{ id, kept: null, error: message(e) }];
    }
  });
  // The one changed last comes first.
  return copies.sort((a, b) => (b.kept?.keptAt ?? '').localeCompare(a.kept?.keptAt ?? ''));
}

export function Setup({ onStart, notice }: { onStart: (start: Start) => void; notice: string }) {
  // Every copy kept in this browser. Read when the screen is shown, and again at each click that
  // acts on a copy, since another tab may have changed the store meanwhile.
  const [copies, setCopies] = useState(keptCopies);
  const fresh = () => {
    const now = keptCopies();
    setCopies(now);
    return now;
  };
  // The link may name the video by its id; the field always holds a whole address. A video that is
  // already in the list above is continued from there, so the field is left for another one.
  const [video, setVideo] = useState(() => (linkId ? (copies.some((c) => c.id === linkId) ? '' : watchUrl(linkId)) : linkVideo));
  // With a receiving program, a person signs in with Discord before anything else, and their Discord
  // handle is a code made from their Discord account. Without one (the page as a developer runs it), a handle is typed in.
  const needSignIn = receiver !== '';
  const [who, setWho] = useState<SignedIn | null>(() => (needSignIn ? signedIn() : null));
  const [signing, setSigning] = useState<AbortController | null>(null); // a sign-in is under way
  const [handle, setHandle] = useState(remembered(TYPED_HANDLE_KEY));
  const ready = !needSignIn || who !== null;
  const [opened, setOpened] = useState<Labels | null>(null);
  const [from, setFrom] = useState<'kept' | 'file' | 'new' | null>(null); // null: not chosen yet
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);
  const [guide, setGuide] = useState(false);
  const id = videoId(video);
  useEffect(() => {
    if (!guide) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGuide(false);
      if (e.key === 'Tab') e.preventDefault(); // or Tab walks to the buttons behind the guide
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guide]);
  // An error is shown under the handle box, near the top: bring it into view wherever the click was,
  // each time something is refused, also when the message is the same as last time.
  const [refused, setRefused] = useState(0);
  const say = (text: string) => {
    setError(text);
    setRefused((n) => n + 1);
  };
  useEffect(() => {
    if (error) document.querySelector('.setup [role=alert]')?.scrollIntoView({ block: 'center' });
  }, [refused]);

  // The copy of the video in the field, if there is one.
  const copy = copies.find((c) => c.id === id) ?? null;
  // What will be used when nothing was chosen: the kept copy if there is one, else an opened file, else a new file.
  const choice = from ?? (copy?.kept ? 'kept' : opened ? 'file' : 'new');
  // "Advanced" is closed until it is opened by hand, or the labels chosen need what is in it.
  const chosen = choice === 'kept' ? copy?.kept?.file : choice === 'file' ? opened?.file : undefined;
  const [asked, setAsked] = useState<boolean | null>(null); // null: the section was not opened or closed by hand
  const advanced = asked ?? (!!chosen && needsVideoFile(chosen));
  // Other labels chosen: what was done by hand for the earlier ones no longer counts.
  useEffect(() => setAsked(null), [id, choice, opened]);

  /** Hand over a kept copy as a file, unchecked: the way out when it can no longer be opened. */
  function downloadKept(videoOf: string) {
    const store = browserStore();
    const out = store ? keptText(store, videoOf) : null;
    if (!out) return say('There is no copy of this video kept in this browser.');
    download(out.name, out.text);
    setError('');
  }

  /** Sign in with Discord. Called straight from the click, so the small window may open. */
  async function signIn() {
    setError('');
    const cancel = new AbortController();
    setSigning(cancel);
    try {
      setWho(await signInWithDiscord(cancel.signal));
    } catch (e) {
      say(message(e));
    } finally {
      setSigning(null);
    }
  }

  /** Forget everything this page keeps in the browser, and start the page again. */
  function clear() {
    const store = browserStore();
    const copies = fresh(); // what is in the store now, not what the screen showed
    const unsaved = copies.filter((c) => c.kept && !c.kept.inAFile && count(c.kept.file) > 0).length;
    const unreadable = copies.filter((c) => c.error).length;
    const what = !store ? 'This browser\'s storage is turned off, so the page keeps nothing in it.'
      : copies.length === 0 ? 'No labels are kept in this browser.'
      : `This removes the labels kept in this browser for ${copies.length} video(s): ${copies.map((c) => c.id).join(', ')}.`
        + (unsaved ? ` ${unsaved} of them hold labels that were never saved to a file: those labels will be lost.` : '')
        + (unreadable ? ` ${unreadable} of them cannot be opened; "Download the kept copy" can still save them first.` : '');
    const tabs = copies.length ? ' Another tab or window that is labelling keeps its labels on screen, but stops keeping a copy.' : '';
    if (!window.confirm(`${what}${tabs}\n\nIt also forgets your ${needSignIn ? 'Discord sign-in' : 'handle'} and starts this page again. Label files you already downloaded are not touched.\n\nClear?`)) return;
    try {
      if (store) clearAll(store);
    } catch (e) {
      return say(`The browser's storage could not be cleared: ${message(e)}`);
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
      say(message(e));
    }
  }

  /** The handle as it will be written, or null after saying what is wrong with it. */
  function handleOr(): string | null {
    if (needSignIn) {
      // The sign-in may have run out while this screen was open.
      const now = signedIn();
      if (now?.handle !== who?.handle) setWho(now);
      if (!now) say('Your Discord sign-in has run out. Sign in again.');
      return now?.handle ?? null;
    }
    try {
      return checkHandle(handle);
    } catch (e) {
      say(`${message(e)} Your handle goes in the "Your handle" box.`);
      return null;
    }
  }

  /**
   * The frame rate for a video: what this link says about it, else what was remembered beside the
   * kept copy that is being continued on YouTube (pass null when it is not).
   */
  function rateFor(videoOf: string, keptRate: number | null): { fps: number | null; remembered: boolean } | null {
    if (!linkRateIsFor(videoOf)) return { fps: keptRate, remembered: keptRate !== null };
    if (fpsGiven !== null) return { fps: fpsGiven, remembered: false };
    say(`The link's frame rate, fps=${fpsText}, is not a frame rate. Ask ${PROJECT} for a correct link, or remove it from the address.`);
    return null;
  }

  /** Load the classes, then hand over to the labelling screen. */
  async function begin(name: string, source: Source, rate: { fps: number | null; remembered: boolean }, labels: Labels | null, title: string | null) {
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

      // Is this video one that must not be labelled? Asked now, before an hour's work, whatever schema the link names.
      let list;
      try {
        const response = await fetch(videosUrl);
        if (!response.ok) throw new Error(`the server answered ${response.status}`);
        list = loadVideoList(await response.json(), videosUrl);
      } catch (e) {
        throw new Error(`Could not load the list of videos that are already done: ${message(e)}. Without it this video cannot be checked, so labelling does not start. Check your connection and try again.`);
      }
      // Labels already made for it are not lost: they stay in the browser and can be saved.
      const keptNote = labels?.fromKept ? ' The labels you made for it are still kept in this browser: "Download current labels" in the list saves them as a file.' : '';
      const gold = labels?.file.role === 'gold'; // gold is made on these videos on purpose
      const reasons = blockedReasons(list, source.id, gold);
      if (reasons.length > 0) throw new Error(`This video is not to be labelled. ${reasons.join(' ')} Pick another video.${keptNote}`);
      const measuredOn = benchmarkVideoIds(list);
      // The receiving program also knows which videos someone else has already sent. Gold is not sent through the page.
      const pass = needSignIn && !gold ? signedIn(0)?.pass : undefined;
      const refused = pass ? await refusalFor(source.id, pass) : null;
      if (refused) throw new Error(`${refused}${keptNote}`);

      if (!needSignIn) remember(TYPED_HANDLE_KEY, name);
      onStart({ schema, schemaUrl: address, otherSchema: overridden, source, benchmarkVideoIds: measuredOn, handle: name, pass: needSignIn ? signedIn(0)?.pass ?? null : null, fps: rate.fps, fpsRemembered: rate.remembered, title, labels });
    } catch (e) {
      say(message(e));
    } finally {
      setBusy(false);
    }
  }

  /** One click on a video already started: open it on YouTube with its kept labels. */
  function resume(shown: Copy) {
    setError('');
    const c = fresh().find((x) => x.id === shown.id);
    if (!c?.kept) return say(c?.error || `${keptName(shown.id)} is no longer there: it was cleared, perhaps in another tab.`);
    const name = handleOr();
    const rate = rateFor(c.id, c.kept.fps);
    if (name === null || rate === null) return;
    void begin(name, { kind: 'youtube', id: c.id }, rate, { file: c.kept.file, name: keptName(c.id), inAFile: c.kept.inAFile, fromKept: true }, c.kept.title);
  }

  /** A copy that needs its video file: put the video in the field and show where the file is chosen. */
  function resumeWithFile(c: Copy) {
    setError('');
    setVideo(watchUrl(c.id));
    setFrom('kept');
    setAsked(true);
    // The file chooser is in "Advanced", further down the page: bring it into view once it is open.
    requestAnimationFrame(() => document.querySelector('details.advanced')?.scrollIntoView({ block: 'center' }));
  }

  /** Start from what the form says. */
  function start(pick: (id: string) => Source) {
    setError('');

    if (!id) {
      return say(bareId(video)
        ? `Paste the whole address of the video, not only its id. It looks like ${watchUrl(video.trim())}`
        : 'Paste the address of the YouTube video first. Copy it from your browser\'s address bar: it looks like https://www.youtube.com/watch?v=…');
    }
    const copy = fresh().find((c) => c.id === id) ?? null; // as the store is now
    const live = from ?? (copy?.kept ? 'kept' : opened ? 'file' : 'new');
    // `choice` is what "Labels to start from" showed when the button was pressed.
    if (live !== choice) return say('The labels this browser keeps for this video changed after this page was shown, perhaps in another tab. Look at what the page offers now, then press the button again.');
    const source = pick(id);
    const name = handleOr();
    // A remembered rate goes with its copy, continued on YouTube. A video file is measured, and other labels start afresh.
    const rate = rateFor(id, source.kind === 'youtube' && choice === 'kept' ? copy?.kept?.fps ?? null : null);
    if (name === null || rate === null) return;
    if (copy?.error && choice !== 'kept') {
      // A damaged copy is not dropped silently: the person decides.
      if (!window.confirm(`${copy.error}\n\nIt cannot be opened, and it will be replaced when you make a change. Go on?`)) return;
    }
    let labels: Labels | null = null;
    if (choice === 'kept') {
      if (!copy?.kept) return say(copy?.error || 'There is no copy of this video kept in this browser.');
      labels = { file: copy.kept.file, name: keptName(id), inAFile: copy.kept.inAFile, fromKept: true };
    } else {
      if (choice === 'file') {
        if (!opened) return say('Choose the label file to open under "Advanced", or pick another way to start.');
        labels = opened;
      }
      // The copy is replaced by the first change. Ask, unless it holds nothing more than what is being opened.
      const held = copy?.kept && count(copy.kept.file) > 0 && !(labels && sameFile(labels.file, copy.kept.file)) ? copy.kept : null;
      const what = held?.inAFile ? 'that differ from what you are opening (a download of them was started earlier)' : 'that were never saved to a file';
      if (held && !window.confirm(`This browser holds ${count(held.file)} label(s) for this video ${what}. They will be replaced when you make a change. Go on?`)) return;
    }
    void begin(name, source, rate, labels, copy?.kept?.title ?? null); // the title is the video's, whatever labels are used
  }

  const command = id ? `yt-dlp -f "bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4]" -o "${id}.mp4" "${watchUrl(id)}"` : '';
  const when = (k: Kept) => new Date(k.keptAt).toLocaleString();
  const options = (copy?.kept ? 1 : 0) + (opened ? 1 : 0); // ways to start other than a new, empty file

  return (
    <main class="setup">
      <header class="brand">
        <img src="./icon-192.png" alt="" width="52" height="52" />
        <div>
          <h1>{TOOL}</h1>
          <p>
            Label a Super Smash Bros. Ultimate set for {PROJECT}: mark what is happening on screen, game by game.
            The video plays from YouTube and is never uploaded.
          </p>
          <button type="button" class="help" onClick={() => setGuide(true)}>How to label</button>
        </div>
      </header>
      {otherSchema && <p class="error" role="note">This link uses a schema that is not {PROJECT}'s: {otherSchema}. Labels made with it may not be accepted by {PROJECT}.</p>}

      <section class="who">
        {!needSignIn ? (
          <label>
            Your handle
            <input type="text" value={handle} onInput={(e) => setHandle(e.currentTarget.value)} placeholder="a made-up name" autocomplete="off" />
            <small>Written into the label file on what you label. Label files are public: do not use your real name or an email address.</small>
          </label>
        ) : who ? (
          <p class="signedin">
            Signed in with Discord.{' '}
            <button type="button" class="link" disabled={busy} onClick={() => { signOut(); setWho(null); }}>Sign out</button>
            <small>Your labels carry the code <b>{who.handle}</b>, not your name. It is always the same for your Discord account.</small>
          </p>
        ) : (
          <>
            <h2>Sign in to start</h2>
            <p class="note">
              Labelling is for members of {PROJECT}'s Discord server: only a member can sign in or send labels. Label files are public, so
              your name is not written into them: your labels carry a code made from your Discord account, which only {PROJECT} can match
              to you. {PROJECT} keeps your Discord id privately with each file you send. Your username is not kept, and your email address
              is not asked for.
            </p>
            {signing
              ? <p>Waiting for you to finish in the small Discord window. <button type="button" class="link" onClick={() => signing.abort()}>Cancel</button></p>
              : <button type="button" class="primary big" onClick={() => void signIn()}>Sign in with Discord</button>}
          </>
        )}
      </section>
      {error && <p class="error" role="alert">{error}</p>}
      {copies.length > 0 && (
        <section class="resume">
          <h2>{ready ? 'Continue where you left off' : 'Labels kept in this browser'}</h2>
          {!ready && <p class="note">Sign in to continue these. You can download them without signing in.</p>}
          <ul>
            {copies.map((c) => (
              <li>
                <div>
                  {c.kept?.title && <b>{c.kept.title}</b>}
                  <a class={c.kept?.title ? 'under' : ''} href={watchUrl(c.id)} target="_blank" rel="noreferrer">{watchUrl(c.id)}</a>
                  {c.kept
                    ? <small>
                        {count(c.kept.file)} label(s), last changed {when(c.kept)}{c.kept.inAFile ? '' : '. Not saved to a file yet'}.{' '}
                        <button type="button" class="link" disabled={busy} onClick={() => downloadKept(c.id)} title={`Saves these labels as ${c.id}.json, as they are, without opening the video`}>Download current labels</button>
                      </small>
                    : <small class="error">{c.error}</small>}
                </div>
                {!c.kept ? <button type="button" disabled={busy} onClick={() => downloadKept(c.id)}>Download the kept copy</button>
                  : !ready ? null
                  : needsVideoFile(c.kept.file) ? <button type="button" disabled={busy} onClick={() => resumeWithFile(c)} title="These labels were made with the video file on a computer, so they are continued with that file">Continue with the video file…</button>
                  : <button type="button" class="primary" disabled={busy} onClick={() => resume(c)}>Continue</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {ready && <>

      <section class="new">
        <h2>{copies.length > 0 ? 'Label another video' : 'Label a video'}</h2>
        <label>
          YouTube address of the video
          <input type="text" value={video} onInput={(e) => setVideo(e.currentTarget.value)} placeholder="https://www.youtube.com/watch?v=…" />
          <small>
            {id ? `The label file will be ${id}.json.${linkRateIsFor(id) && fpsGiven ? ` Frame rate from the link: ${Math.round(fpsGiven * 1000) / 1000}.` : ''}`
              : bareId(video) ? 'This is only the video\'s id. Paste the whole address, starting with https://'
              : video.trim() ? 'This does not look like a YouTube address. Copy it from your browser\'s address bar.'
              : 'Open the video on YouTube, copy the address from your browser\'s address bar, and paste it here.'}
          </small>
        </label>

        {options > 0 && (
          <fieldset class="labels">
            <legend>Labels to start from</legend>
            {copy?.kept && (
              <label>
                <input type="radio" name="from" checked={choice === 'kept'} onChange={() => setFrom('kept')} />
                Continue the copy kept in this browser: {count(copy.kept.file)} label(s), last changed {when(copy.kept)}
                {copy.kept.inAFile ? ' (also downloaded as a file)' : ' (never saved to a file)'}
              </label>
            )}
            {opened && (
              <label>
                <input type="radio" name="from" checked={choice === 'file'} onChange={() => setFrom('file')} />
                The label file {opened.name}: {count(opened.file)} label(s) for video {opened.file.video_id}
              </label>
            )}
            <label>
              <input type="radio" name="from" checked={choice === 'new'} onChange={() => setFrom('new')} />
              Start a new, empty file
            </label>
          </fieldset>
        )}
        {copy?.error && <p class="error">{copy.error}</p>}

        <button class="primary big" disabled={busy} onClick={() => start((vid) => ({ kind: 'youtube', id: vid }))}>Label on YouTube</button>
      </section>

      <details class="advanced" open={advanced} onToggle={(e) => { if (e.currentTarget.open !== advanced) setAsked(e.currentTarget.open); }}>
        <summary>Advanced</summary>

        <h3>Open a label file</h3>
        <p>Start from a label file on your computer, for example one you downloaded earlier or were sent to correct.</p>
        <label class="file">
          The label file:{' '}
          <input
            type="file" accept=".json,application/json" disabled={busy}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void openLabels(file);
            }}
          />
        </label>
        {opened && <small>{opened.name} is chosen: {count(opened.file)} label(s) for video {opened.file.video_id}. Start with "Label on YouTube" above, or with the video file below.</small>}

        <h3>Label from a downloaded copy</h3>
        <p>Download the video yourself, then open the file here. It stays on your computer. A gold file can only be opened this way.</p>
        {command ? <pre>{command}</pre> : <small>Paste the video's YouTube address above first.</small>}
        <label class="file">
          The video file:{' '}
          <input
            type="file"
            accept="video/*"
            disabled={busy}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = ''; // so choosing the same file again after an error starts again
              if (file) start((vid) => ({ kind: 'local', id: vid, file }));
            }}
          />
        </label>

        {id && copy && (
          <>
            <h3>Download the kept copy</h3>
            <p>
              Saves the labels this browser keeps for this video as {id}.json without opening or checking them. Use it when the copy
              cannot be opened: the file can be corrected and opened again above. The copy in the browser is not changed.
            </p>
            <button type="button" onClick={() => downloadKept(id)}>Download the kept copy</button>
          </>
        )}
      </details>

      </>}
      {guide && <Guide onClose={() => setGuide(false)} />}
      <footer class="clear">
        <button type="button" class="quiet" disabled={busy} onClick={clear}>Clear</button>
        <small>Starts this page again and forgets what it keeps in this browser: your {needSignIn ? 'Discord sign-in' : 'handle'} and every kept copy of labels.</small>
      </footer>
    </main>
  );
}
