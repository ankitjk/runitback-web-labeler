// The labelling screen: the tool's own player controls around the video, the
// two segment strips, the classes (their definitions open in a window), and the segment list.
// Every key press becomes one function of core/session.ts.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fileName, fileText, GUIDE_SEEN_KEY, keep, keptAt } from '../core/autosave';
import { saveFile, type LabelFile } from '../core/file';
import { checkForImport, GOLD_MAX_UNLABELLED_SEC, goldGamesCounted, unlabelledSec, type Problem } from '../core/importCheck';
import { check, trusted, watch } from '../core/guard';
import { commandFor } from '../core/keys';
import { PROJECT, TOOL } from '../core/project';
import { exampleUrl, matchingValues, type GroupField } from '../core/schema';
import { describe, segmentAt, type Segment } from '../core/segments';
import * as session from '../core/session';
import type { Recorder, Session } from '../core/session';
import { frameAt, frameTime, roundTime, snapFrame } from '../core/time';
import { knownQuality, lowQuality, qualityLabel, watchUrl } from '../core/youtube';
import { Markdown } from './Markdown';
import { createLocalPlayer, createYouTubePlayer, type Player } from './players';
import type { Start } from './Setup';
import { download } from './download';
import { Guide } from './Guide';
import { send } from './send';
import { browserStore, remember, remembered } from './storage';
import { drawStrip, timeAt, UNKNOWN_CLASS, type StripState } from './strip';

const CLOSEUP_SECS = 10;
const JUMP_MS = 1500; // how long a player is given to report the frame a jump sent it to
const OPENING_MS = 4000; // how long after opening a jump may still start YouTube's player by itself
const RATES = [0.25, 0.5, 1, 1.5, 2];
const FRAME_RATES = [24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60];
const COMMANDS: [string, string][] = [
  ['Space', 'Play / pause'], ['← →', 'Previous / next frame (1 second while playing)'], ['Shift+→', 'Jump to the next unlabelled part'], ['S', 'Mark; a class key labels from the mark to here'],
  ['E', 'Close the open label here'], ['C', 'Change the class of the segment'], ['K', 'Cut the segment here'],
  ['[ ]', 'Move the start / end here'], ['Delete', 'Delete the segment'], ['Esc', 'Cancel; clear the selection'], ['Ctrl+Z', 'Undo'], ['Ctrl+S', 'Save the labels to a file'],
];

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, '0')}`;
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** "a", "a and b", "a, b and c". */
const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
/** A group field with more values than this gets a box to type in, so one can be found without reading them all. */
const LONG_LIST = 12;

export function Labeler({ start, onExit }: { start: Start; onExit: (notice: string) => void }) {
  const { schema, schemaUrl, source, handle } = start;
  const box = useRef<HTMLDivElement>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const [state, setState] = useState<Session | null>(null);
  // The labels as they are in a file on the person's disk, or null when they are in no file.
  const [inFile, setInFile] = useState<LabelFile | null>(null);
  const [keepError, setKeepError] = useState('');
  const [saved, setSaved] = useState(false); // a download was started in this session
  // Times are stored as frame starts at this rate. The session holds it, so it is recorded with the labels.
  const fps = state?.by.fps ?? 60;
  // A stream below 720p showed 30 pictures a second in the one measurement made (README), so on a
  // faster grid only every second frame has its own picture: step and mark on those.
  const low = lowQuality(state?.by.quality);
  const stride = low && fps >= 50 && fps <= 60 ? 2 : 1;
  const frozen = !!state?.stopped; // the player is showing another video: no control acts on it
  const [rate, setRate] = useState(1);
  const [playing, setPlaying] = useState(false);
  // An explanation shown in a pop-up: a class id, or 'guide' for the schema's "How to choose".
  const [panel, setPanel] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<GroupField | null>(null);
  const [typed, setTyped] = useState(''); // what was typed into a long chooser to narrow it
  const choose = (f: GroupField | null) => {
    setTyped('');
    setChoosing(f);
  };
  const [checking, setChecking] = useState(false); // the list of what would be refused is open
  // The guide opens by itself the first time a video is opened in this browser; after that it is behind its button.
  const [guide, setGuide] = useState(() => remembered(GUIDE_SEEN_KEY) === '');
  const closeGuide = () => {
    remember(GUIDE_SEEN_KEY, 'yes');
    setGuide(false);
  };
  // Sending the labels to the project: null when the dialog is closed.
  type Sending = { step: 'ask' } | { step: 'sending' } | { step: 'received'; at: string; labels: number; games: number } | { step: 'refused'; error: string; problems: Problem[] };
  const [sending, setSending] = useState<Sending | null>(null);
  // The segment the playhead is on, found the way the edit keys find it; 'overlap' where two cover it.
  const [under, setUnder] = useState<Segment | 'overlap' | null>(null);

  // The newest values, for the key handler and the drawing loop.
  const live = useRef({ state, player, fps, choosing, stride, checking, sending, guide, panel });
  live.current = { state, player, fps, choosing, stride, checking, sending, guide, panel };

  // Whether this page can send the labels to the project: it has a sign-in, and the schema is the project's own.
  const canSend = !!start.pass && !start.otherSchema;
  const colors = useMemo(() => new Map(schema.classes.map((c) => [c.id, c.color])), [schema]);
  const colorOf = (cls: string) => colors.get(cls) ?? UNKNOWN_CLASS;
  const group = schema.groupName;

  // Create the player, then open the labels (or a new label file) for the video.
  useEffect(() => {
    let made: Player | null = null;
    let cancelled = false;
    (async () => {
      if (!box.current) return;
      try {
        let rateFound: number | null = null;
        if (source.kind === 'youtube') made = await createYouTubePlayer(box.current, source.id);
        else ({ player: made, fps: rateFound } = await createLocalPlayer(box.current, source.file));
        if (cancelled) return made.destroy();
        const by: Recorder = {
          handle, mode: source.kind, duration: roundTime(made.duration), ...session.chooseRate(source.kind, rateFound, start.fps),
          quality: source.kind === 'youtube' ? made.quality() : null, qualitySeen: source.kind === 'youtube' ? made.quality() : null, resolution: made.resolution(),
        };
        // A file that disagrees with this video, schema or mode is refused here, and the first screen shows why.
        const opened = start.labels
          ? session.openSession(start.labels.file, start.labels.name, source.id, schema, by)
          : session.startSession(session.newFile(source.id, watchUrl(source.id), by.duration, schema.groupFields), by);
        // Labels that are continued start where they stop: at the first unlabelled part.
        const rate = opened.by.fps;
        const gap = start.labels && opened.file.games.some((g) => g.labels.length > 0) ? session.nextUnlabelled(opened.file, -1, 0.5 / rate) : null;
        const jump = gap !== null && gap.time > 0;
        if (gap && jump) {
          made.seekFrame(frameAt(gap.time, rate), rate);
          jumping.current = { frame: frameAt(gap.time, rate), until: performance.now() + JUMP_MS };
          // YouTube's player may start playing when it is moved before it has played: the drawing loop stops that.
          if (made.kind === 'youtube') opening.current = { frame: frameAt(gap.time, rate), until: performance.now() + OPENING_MS };
        }
        setPlayer(made);
        // Shown in the group the part is in. `follow` changes no label here: nothing is pending in a session just opened.
        setState(gap && jump ? { ...session.follow(opened, gap.time, group), message: `Continuing at ${clock(gap.time)}, where the first unlabelled part starts.` } : opened);
        // A new file has nothing in it yet, so there is nothing to lose.
        const safe = start.labels ? start.labels.inAFile : true;
        setInFile(safe ? opened.file : null);
        keptCopy.current = { file: opened.file, inAFile: safe, title: start.title };
        const store = browserStore();
        lastKeptAt.current = store ? keptAt(store, source.id) : null;
      } catch (e) {
        if (!cancelled) onExit(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      made?.destroy();
    };
  }, []);

  // Set when continued labels moved YouTube's player on opening: the frame to hold it on, for a short while.
  const opening = useRef<{ frame: number; until: number } | null>(null);

  // Set by a jump: until the player reports this frame, the frame it reports is not followed into another group.
  const jumping = useRef<{ frame: number; until: number } | null>(null);

  // The video's title, for the list of copies on the first screen: what was kept before, until YouTube's player gives it.
  const [title, setTitle] = useState(start.title);
  const titleRef = useRef(title);
  titleRef.current = title;

  // Keep a copy in the browser after every change, so a closed tab loses nothing.
  const keptCopy = useRef<{ file: LabelFile; inAFile: boolean; title: string | null } | null>(null);
  const lastKeptAt = useRef<string | null>(null); // when the copy in the browser was last written, as this tab knows it
  const ours = useRef(start.labels?.fromKept === true); // the copy in the browser holds this session's labels
  useEffect(() => {
    if (!state || !keptCopy.current) return;
    const inAFile = state.file === inFile;
    const same = keptCopy.current.file === state.file && keptCopy.current.inAFile === inAFile;
    if (same && keptCopy.current.title === title) return;
    // A title alone is added only to a copy that holds these very labels: the one this session was opened
    // from, or one this tab has written. It never makes a copy, and never replaces one the person did not open
    // (the first screen promises that copy stays until a change is made).
    if (same && (!ours.current || lastKeptAt.current === null)) return;
    try {
      const store = browserStore();
      if (!store) throw new Error('this browser has its storage turned off');
      // Another tab on the same video shares the copy. Do not replace what it wrote.
      if (keptAt(store, state.file.video_id) !== lastKeptAt.current) throw new Error('another tab or window changed the copy of this video');
      // A title is not a change to the labels: the copy keeps the time of its last change.
      const at = same && lastKeptAt.current !== null ? lastKeptAt.current : new Date().toISOString();
      // On YouTube the link's rate goes with the copy, so it can be continued without the link. A video file is measured each time.
      keep(store, state.file, at, inAFile, { fps: source.kind === 'youtube' ? start.fps : null, title });
      lastKeptAt.current = at;
      ours.current = true;
      keptCopy.current = { file: state.file, inAFile, title };
      setKeepError('');
    } catch (e) {
      setKeepError(e instanceof Error ? e.message : String(e));
    }
  }, [state?.file, inFile, title]);
  const dirty = state !== null && state.file !== inFile;

  // What the project's import would refuse in the file as it would be saved now.
  const classIds = useMemo(() => schema.classes.map((c) => c.id), [schema]);
  const sent = useMemo(() => {
    // A file with no label in it is not sent, and what it lacks (the video's details) is written with the first label.
    if (!state || state.file.games.every((g) => g.labels.length === 0)) return { empty: true, problems: [], gold: null as unknown[] | null };
    const data = saveFile(state.file);
    const role = state.file.role === 'gold' ? 'gold' : 'training';
    // The import also compares the file with its own copy of the video; the page does not have that copy.
    return { empty: false, problems: checkForImport(data, fileName(state.file), role, null, classIds, start.benchmarkVideoIds, schema.groupFields), gold: role === 'gold' ? goldGamesCounted(data) : null };
  }, [state?.file, classIds, schema]);
  // The groups with more left unlabelled than counts as finished, for the question before sending.
  const unfinished = useMemo(
    () => (state ? state.file.games.map((g) => ({ game: g.game_number, seconds: unlabelledSec(g) })).filter((u) => u.seconds > GOLD_MAX_UNLABELLED_SEC) : []),
    [state?.file],
  );
  const refusals = useRef(0);
  refusals.current = sent.problems.length;
  // On a local file the rate is written into the label file, so it is never left at a default nobody confirmed.
  const mustChoose = state !== null && state.by.mode === 'local' && state.by.fpsFrom === 'unset' && !('fps' in state.file);

  /** Save the labels as a file. A page cannot write to disk itself: the browser downloads the file. */
  const save = () => {
    const s = live.current.state;
    if (!s) return;
    const name = fileName(s.file);
    download(name, fileText(s.file));
    setInFile(s.file);
    setSaved(true);
    const open = s.pending?.kind === 'open' ? ` The open ${s.pending.cls} label is not in it: close it with E and save again.` : '';
    const refused = refusals.current > 0 ? ` ${PROJECT} would refuse this file (${refusals.current} problem(s)): press "Check file".` : '';
    setState((x) => (x ? { ...x, message: `Download of ${name} started: check that it arrived. The file must keep exactly this name, so rename it if your browser changed it.${open}${refused}` } : x));
  };

  /** Close the send dialog. While the file is on its way it stays open: the answer must be seen. */
  const closeSending = () => {
    if (live.current.sending?.step !== 'sending') setSending(null);
  };
  /** Send the labels as they are now, with the pass from the sign-in. */
  const sendNow = async () => {
    const s = live.current.state;
    if (!s || !start.pass || live.current.sending?.step === 'sending') return; // a second click while it is on its way
    live.current.sending = { step: 'sending' };
    const name = fileName(s.file);
    setSending({ step: 'sending' });
    const out = await send(name, fileText(s.file), start.pass); // exactly what "Download current labels" would write
    setSending(out.ok ? { step: 'received', at: out.receivedAt, labels: out.labels, games: out.games } : { step: 'refused', error: out.error, problems: out.problems });
    if (out.ok) setState((x) => (x ? { ...x, message: `${PROJECT} received ${name}: ${out.labels} label(s).` } : x));
  };

  /** The playhead as a stored time: the start of the frame on screen. */
  const now = () => {
    const { player: p, fps: f, stride: n } = live.current;
    return p ? frameTime(snapFrame(p.frame(f), n), f) : 0;
  };
  const act = (step: (s: Session, t: number) => Session) => setState((s) => (s ? step(s, now()) : s));
  const seekTime = (t: number) => !live.current.state?.stopped && live.current.player?.seekFrame(frameAt(Math.max(0, t), live.current.fps), live.current.fps);

  /** Jump to where the next unlabelled part starts; after the last one, back to the first. */
  const toUnlabelled = () => {
    const { state: s, player: p, fps: f, stride: n } = live.current;
    if (!s || !p || s.stopped) return;
    const here = now(); // before the jump
    const jump = (x: Session) => session.jumpToUnlabelled(x, here, n / f, 0.5 / f, group);
    const { time } = jump(s);
    if (time !== null) {
      p.pause();
      seekTime(time);
      jumping.current = { frame: frameAt(time, f), until: performance.now() + JUMP_MS };
    }
    setState((x) => (x ? jump(x).session : x));
  };

  // Keys.
  useEffect(() => {
    const classByKey = new Map(schema.classes.map((c) => [c.key.toLowerCase(), c.id]));
    const fieldByKey = new Map(schema.groupFields.map((f) => [f.key.toLowerCase(), f]));
    const onKey = (e: KeyboardEvent) => {
      const { player: p, fps: f, state: s } = live.current;
      const dialog = live.current.choosing || live.current.checking || live.current.sending;
      const target = e.target as HTMLElement | null;
      // Typing in a field is not a command. The timeline is a field too, but it takes no typing.
      const typing = target && (/^(SELECT|TEXTAREA)$/.test(target.tagName) || (target instanceof HTMLInputElement && target.type !== 'range'));
      // The guide, or an explanation: Esc closes it, also while the video is still loading. No key labels behind it, and the
      // other keys are left to the browser, so the arrow and page keys scroll it.
      if (live.current.guide || live.current.panel) {
        if (e.key === 'Escape') (live.current.guide ? closeGuide() : setPanel(null));
        // Tab would walk to the buttons behind the guide, and Ctrl+S would open the browser's own "save page".
        if (e.key === 'Tab' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's')) e.preventDefault();
        return;
      }
      if (!p || !s) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      // Before the check for typing: Ctrl+S saves the labels from the chooser's box too.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && key === 's') {
        e.preventDefault(); // or the browser offers to save the page itself
        return save();
      }
      if (typing) return;
      opening.current = null; // the person has taken over: nothing is held any more
      if (dialog) {
        // While a dialog is open, only Esc does anything here, so no key edits behind it. A long chooser's box takes
        // its own typing, Enter and Esc: with the keyboard in it, this is not reached.
        if (key === 'Escape') {
          choose(null);
          setChecking(false);
          closeSending();
        }
        return e.preventDefault();
      }
      if (s.stopped !== null) return e.preventDefault(); // the player is showing another video: no key acts on it
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && key === 'z') {
        e.preventDefault();
        return setState((x) => (x ? session.undo(x) : x));
      }
      // AltGr (which some keyboards need for [ and ]) reports as Ctrl+Alt: let it through.
      if ((e.ctrlKey || e.metaKey || e.altKey) && !e.getModifierState('AltGraph')) return;
      const n = live.current.stride;
      const step = (frames: number) => p.seekFrame(snapFrame(p.frame(f), n) + frames * n, f);
      const handlers: Record<string, () => void> = {
        ' ': () => (p.playing() ? p.pause() : p.play()),
        ArrowLeft: () => step(p.playing() ? -Math.round(f / n) : -1),
        ArrowRight: () => (e.shiftKey ? toUnlabelled() : step(p.playing() ? Math.round(f / n) : 1)),
        s: () => act(session.mark),
        e: () => act(session.close),
        c: () => act(session.startChange),
        k: () => act(session.cutHere),
        '[': () => act((x, t) => session.moveEdgeHere(x, 'start', t)),
        ']': () => act((x, t) => session.moveEdgeHere(x, 'end', t)),
        Delete: () => act(session.removeTarget),
        Backspace: () => act(session.removeTarget),
        Escape: () => {
          choose(null);
          setState((x) => (x ? session.cancel(x) : x));
        },
        g: () => act((x, t) => session.startNextGroup(x, t, roundTime(p.duration), schema.groupFields, group)),
      };
      const cls = classByKey.get(key);
      const field = fieldByKey.get(key);
      const run = handlers[key] ?? (cls ? () => act((x, t) => session.pressClass(x, cls, t)) : field ? () => choose(field) : null);
      if (!run) return;
      e.preventDefault();
      run();
    };
    // A clicked button or the dragged timeline keeps the keyboard, and would
    // then act on Space or the arrow keys itself. Give the keyboard back.
    const release = (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.closest('button') || (el instanceof HTMLInputElement && el.type === 'range'))) (document.activeElement as HTMLElement | null)?.blur();
    };
    // A press anywhere on the page means the person has taken over, as a key does.
    const taken = () => (opening.current = null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('click', release);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointerdown', taken);
    window.addEventListener('blur', taken); // a press inside YouTube's player reaches the page only as this
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('click', release);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointerdown', taken);
      window.removeEventListener('blur', taken);
    };
  }, [schema]);

  // Warn before leaving with labels that are in no file.
  const dirtyNow = useRef(false);
  dirtyNow.current = dirty;
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirtyNow.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // The drawing loop: once per display frame, read the player and redraw what moves.
  const overview = useRef<HTMLCanvasElement>(null);
  const closeup = useRef<HTMLCanvasElement>(null);
  const timeLabel = useRef<HTMLSpanElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const stripState = (windowSecs: number | null): StripState | null => {
    const { state: s, player: p, fps: f } = live.current;
    if (!s || !p) return null;
    const g = session.currentGroup(s);
    return { labels: g.labels, groupStart: g.start_sec, groupEnd: g.end_sec, playhead: snapFrame(p.frame(f), live.current.stride) / f, pending: s.pending, selected: s.selected, colorOf, windowSecs };
  };
  useEffect(() => {
    let handle = 0;
    const tick = () => {
      handle = requestAnimationFrame(tick);
      const { state: s, player: p, fps: f } = live.current;
      if (!s || !p) return;
      // The embedded player can move to another video by itself. core/guard.ts decides what to do
      // about what the player reports; until it trusts the player again, nothing below runs.
      if (p.kind === 'youtube') {
        const { guard: g, act: todo } = check(guard.current, { showing: p.showing(), frame: p.frame(f), state: p.state() }, performance.now());
        guard.current = g;
        const other = g.other ? `another video (${g.other})` : 'a video it does not name';
        if (todo === 'stop' || todo === 'load') {
          p.restore(g.frame / f);
          const stuck = g.asked > 3 ? ' It is not coming back: save your labels, close the video and open it again.' : '';
          setState((x) => (x ? session.stop(x, `YouTube is showing ${other}. Loading ${source.id} again…${stuck}`) : x));
        } else if (todo === 'play') p.play();
        else if (todo === 'settle') {
          p.pause();
          p.seekFrame(g.frame, f);
        } else if (todo === 'resume') {
          setState((x) => (x ? session.resume(x, `YouTube had moved to ${other}. ${source.id} is loaded again where you were, and no label was changed.`) : x));
        }
        if (!trusted(g) || todo === 'resume') return;
        if (p.quality() !== s.by.quality) setState((x) => (x ? session.setQuality(x, p.quality()) : x));
        const named = p.title();
        if (named && named !== titleRef.current) setTitle(named);
        // Hold the frame the labels were continued at: put the player back each time it starts by itself,
        // until the person does something or the hold runs out.
        const held = opening.current;
        if (held && performance.now() > held.until) opening.current = null;
        else if (held && p.state() === 'playing') {
          p.pause();
          p.seekFrame(held.frame, f);
        }
      }
      const frame = snapFrame(p.frame(f), live.current.stride);
      const t = frame / f;
      if (timeLabel.current) timeLabel.current.textContent = `${clock(t)} / ${clock(p.duration)}   frame ${frame}`;
      if (slider.current && !dragging.current) slider.current.value = String(frame);
      for (const [canvas, secs] of [[overview.current, null], [closeup.current, CLOSEUP_SECS]] as const) {
        const st = stripState(secs);
        if (canvas && st) drawStrip(canvas, st);
      }
      if (p.playing() !== playingRef.current) setPlaying(p.playing());
      let on: Segment | 'overlap' | null;
      try {
        const labels = session.currentGroup(s).labels;
        const i = segmentAt(labels, frameTime(frame, f));
        on = i === null ? null : labels[i] ?? null;
      } catch {
        on = 'overlap';
      }
      if (on !== underRef.current) setUnder(on);
      // Just after a jump a player may still report where it was: do not follow that back into the group it left.
      const sent = jumping.current;
      if (sent && (performance.now() > sent.until || Math.abs(frame - sent.frame) <= 2)) jumping.current = null;
      const at = jumping.current ? null : session.groupAt(s.file, frameTime(frame, f));
      if (at !== null && at !== s.game) setState((x) => (x ? session.follow(x, frameTime(frame, f), group) : x));
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, []);
  const guard = useRef(watch(source.id));
  const playingRef = useRef(playing);
  const underRef = useRef(under);
  underRef.current = under;
  playingRef.current = playing;

  const onStripClick = (windowSecs: number | null) => (e: MouseEvent) => {
    const st = stripState(windowSecs);
    const canvas = e.currentTarget as HTMLCanvasElement;
    if (!st || live.current.state?.stopped) return;
    const t = timeAt(st, e.offsetX, canvas.clientWidth);
    seekTime(t);
    const index = st.labels.findIndex((seg) => seg.start_sec <= t && t < seg.end_sec);
    setState((x) => (x ? session.select(x, index >= 0 ? index : null) : x));
  };

  // Keep the selected row in view.
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => {
    table.current?.querySelector('tr.selected')?.scrollIntoView({ block: 'nearest' });
  }, [state?.selected, state?.game]);

  // A pop-up takes the keyboard when it opens: an explanation so the arrow and page keys scroll it, a long chooser so typing narrows it.
  const explainBox = useRef<HTMLDivElement>(null);
  const typeBox = useRef<HTMLInputElement>(null);
  useEffect(() => explainBox.current?.focus(), [panel]);
  useEffect(() => typeBox.current?.focus(), [choosing]);

  const current = state ? session.currentGroup(state) : null;
  const seconds = current ? session.secondsByClass(current) : new Map<string, number>();
  const total = [...seconds.values()].reduce((a, b) => a + b, 0) || 1;
  const pending = state?.pending ?? null;
  const open = pending?.kind === 'open' ? pending : null;

  const explained = panel && panel !== 'guide' ? schema.classes.find((c) => c.id === panel) ?? null : null;
  // An explanation covers the video, so the video waits while it is read.
  const explain = (what: string) => {
    player?.pause();
    setPanel(what);
  };
  const valueName = (f: GroupField, id: unknown) => f.values.find((v) => v.id === id)?.name ?? String(id ?? f.default);
  // The fields of this group still at the schema's default, and the same for every group, for the reminders.
  const notSet = current ? session.fieldsAtDefault(current, schema.groupFields) : [];
  // A required one is not a reminder: with a label in its group, the check refuses the file until it is set.
  const mustSet = sent.problems.some((p) => p.code === 'required_field_not_set');
  const reminders = (state?.file.games ?? [])
    .map((g) => ({ game: g.game_number, fields: session.fieldsAtDefault(g, schema.groupFields).filter((f) => !f.required) }))
    .filter((r) => r.fields.length > 0);
  const offered = choosing ? matchingValues(choosing.values, typed) : [];
  const pick = (f: GroupField, value: string) => {
    setState((x) => (x ? session.setGroupField(x, f, value) : x));
    choose(null);
  };

  const leave = () => {
    const question = keepError
      ? 'These labels were not downloaded as a file, and this browser could not keep a copy. They will be lost. Close the video anyway?'
      : 'These labels are not saved to a file yet. A copy is kept in this browser, and you can continue from it later. Close the video?';
    if (dirty && !window.confirm(question)) return;
    onExit('');
  };

  return (
    <div class="labeler">
      <header>
        <img class="mark" src="./icon-192.png" alt="" width="22" height="22" title={TOOL} />
        <strong>{schema.project}</strong>
        {start.otherSchema && <span class="error" title={schemaUrl}>Not {PROJECT}'s schema</span>}
        {/* The video by its title once the player has given one; its id means nothing to a labeller. */}
        <span class="what" title={`Video ${source.id}`}>{title || source.id}</span>
        <span>{source.kind === 'youtube' ? `YouTube player${knownQuality(state?.by.quality) ? ` · ${qualityLabel(state?.by.quality ?? '')}` : ''}` : `Local file${player ? ` · ${player.quality()}` : ''}`}</span>
        <button class="help" onClick={() => { player?.pause(); setGuide(true); }} title="What to do, and which keys do it">How to label</button>
        <span class="grow" />
        {state?.file.role === 'gold' && <span class="unsaved">Gold file</span>}
        {keepError ? <span class="error" role="alert">No copy is kept in this browser ({keepError}). Save to a file often.</span>
          : dirty ? <span class="unsaved">Not saved to a file yet. A copy is kept in this browser.</span>
          : <span>{saved ? 'Download started for these labels' : start.labels ? 'No changes yet' : 'Nothing to save yet'}</span>}
        <button class={sent.problems.length ? 'bad' : ''} onClick={() => setChecking(true)} disabled={!state} title={`What ${PROJECT} would refuse in this file`}>
          Check file{sent.problems.length ? ` (${sent.problems.length})` : ''}
        </button>
        {/* The highlighted button is the way to finish: sending, where this page can send. */}
        <button class={canSend ? '' : 'primary'} onClick={save} disabled={!state} title={`Ctrl+S. Downloads the labels as they are now, as ${source.id}.json`}>Download current labels</button>
        {canSend && <button class="primary" onClick={() => setSending({ step: 'ask' })} disabled={!state} title={`Send these labels to ${PROJECT} when the video is finished`}>Complete</button>}
        <button onClick={leave}>Close video</button>
      </header>

      <div class="left">
        <div class="video" ref={box}>{!player && <p class="loading">Loading the video…</p>}</div>
        <input
          class="timeline" type="range" min="0" step="1" ref={slider} disabled={frozen}
          max={player ? Math.max(0, Math.ceil(player.duration * fps) - 1) : 0}
          onPointerDown={() => (dragging.current = true)}
          onPointerUp={() => (dragging.current = false)}
          onInput={(e) => player?.seekFrame(Number(e.currentTarget.value), fps)}
          aria-label="Position in the video"
        />
        {state?.stopped && <p class="alarm" role="alert">{state.stopped.reason} The keys and the player's controls are off until it is back.</p>}
        {low && !state?.stopped && (
          <p class="alarm" role="alert">
            YouTube is showing a low-quality stream: {qualityLabel(state?.by.quality ?? '')}. Small details are hard to see, and a mark may be a frame off.
            YouTube picks the quality from the size of the player and your connection: make this window larger, or open a downloaded copy instead.
            {stride > 1 && ' The arrow keys move two frames at a time: when measured, a 360p stream showed only every second frame.'}
          </p>
        )}
        <div class="controls">
          <button disabled={frozen} onClick={() => (player?.playing() ? player.pause() : player?.play())}>{playing ? 'Pause' : 'Play'}</button>
          <span class="time" ref={timeLabel}>0:00.00</span>
          <button disabled={frozen || !state} onClick={toUnlabelled} title="Shift+→. Jumps to where the next unlabelled part starts">Next unlabelled</button>
          <label>Speed
            <select value={String(rate)} disabled={frozen} onChange={(e) => { const r = Number(e.currentTarget.value); setRate(r); player?.setRate(r); e.currentTarget.blur(); }}>
              {RATES.map((r) => <option value={String(r)}>{r}x</option>)}
            </select>
          </label>
          <label title="Label times are stored as frame starts at this rate. It cannot be changed once labelling has begun.">Frames per second
            <select value={mustChoose ? '' : String(fps)} disabled={!state || state.changes > 0 || 'fps' in state.file || state.by.fpsFrom === 'project'} onChange={(e) => { const r = Number(e.currentTarget.value); if (r > 0) setState((x) => (x ? session.setFrameRate(x, r) : x)); e.currentTarget.blur(); }}>
              {mustChoose && <option value="">choose…</option>}
              {[...new Set([...FRAME_RATES, fps])].sort((a, b) => a - b).map((r) => <option value={String(r)}>{Math.round(r * 1000) / 1000}</option>)}
            </select>
          </label>
          {state && ('fps' in state.file && state.by.fpsFrom !== 'video'
            ? <span class="note">from the label file</span>
            : state.by.fpsFrom === 'video'
            ? <span class="note">measured from the video file</span>
            : mustChoose
            ? <span class="note warn">could not be measured: choose the video's frame rate before you can label</span>
            : state.by.fpsFrom === 'project'
            ? <span class="note">{start.fpsRemembered ? 'remembered from the link these labels were started with' : 'given by the link'}</span>
            : state.by.fpsFrom === 'person'
            ? <span class="note">set by you</span>
            : <span class="note warn">not reported by the player: set it to the video's frame rate before you start</span>)}
        </div>
        <div class="strip"><span>{cap(group)}</span><canvas ref={overview} onClick={onStripClick(null)} /></div>
        <div class="strip tall"><span>{CLOSEUP_SECS}s</span><canvas ref={closeup} onClick={onStripClick(CLOSEUP_SECS)} /></div>
        <p class="status" role="status">{state?.message ?? ''}</p>
      </div>

      <div class="right">
        {current && (
          <section class="group">
            <h3>{cap(group)} {current.game_number} of {state?.file.games.length}</h3>
            {schema.groupFields.map((f) => (
              <button class={`field${notSet.includes(f) ? ' unset' : ''}`} title={`Key ${f.key}`} onClick={() => choose(f)}>
                <span>{f.name}</span>
                <b>{valueName(f, current[f.id])}</b>
                <kbd>{f.key}</kbd>
              </button>
            ))}
            {notSet.length > 0 && (
              <p class="remind">
                {notSet.length === 1 ? `Remember to set the ${notSet[0]?.name.toLowerCase()} of this ${group}.` : `Remember to set these for this ${group}.`}
                {/* Said only of the project's own schema: another schema's labels are not sent to it at all. */}
                {notSet.some((f) => f.required) && !start.otherSchema && ` ${PROJECT} takes no ${group} that has labels without ${notSet.filter((f) => f.required).length === 1 ? 'it' : 'them'}.`}
              </p>
            )}
          </section>
        )}
        <section class="current">
          <h3>Current segment</h3>
          <dl>
            <dt>{pending?.kind === 'mark' ? 'Mark' : 'Start'}</dt>
            <dd>{pending && pending.kind !== 'change' ? `${pending.start.toFixed(3)}s` : '--'}</dd>
            <dt>Class</dt>
            <dd>
              {open ? <b><i style={{ background: colorOf(open.cls) }} />{open.cls}</b>
                : pending?.kind === 'mark' ? '(press a class key to label from the mark to the playhead)'
                : pending?.kind === 'change' ? '(press a class key to change the class)'
                : '(press a class key to label)'}
            </dd>
            <dt>Playhead</dt>
            <dd>
              {under === 'overlap' ? 'where two segments overlap'
                : under ? <>on <b><i style={{ background: colorOf(under.class) }} />{under.class}</b> {under.start_sec.toFixed(3)}s to {under.end_sec.toFixed(3)}s</>
                : 'on an unlabelled part'}
            </dd>
          </dl>
        </section>

        <section class="classes">
          <h3>Classes <button class="link" onClick={() => explain('guide')} title="Opens the guide to the close calls">How to choose</button></h3>
          <ul>
            {schema.classes.map((c) => (
              <li>
                <button onClick={() => explain(c.id)} title="What this class means, with pictures" aria-haspopup="dialog">
                  <kbd>{c.key}</kbd><i style={{ background: c.color }} />{c.id}
                  <span class="secs">{seconds.get(c.id) ? `${(seconds.get(c.id) ?? 0).toFixed(1)}s` : ''}</span>
                  <span class="bar" style={{ width: `${((seconds.get(c.id) ?? 0) / total) * 100}%`, background: c.color }} />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section class="segments">
          <h3>Labels in this {group} ({current?.labels.length ?? 0})</h3>
          <div class="table" ref={table}>
            <table>
              <thead><tr><th>Start</th><th>End</th><th>Class</th></tr></thead>
              <tbody>
                {current?.labels.map((seg, i) => (
                  <tr
                    class={state?.selected === i ? 'selected' : ''} title={describe(seg) + (seg.needs_review ? ' (needs review)' : '')}
                    onClick={() => setState((x) => (x ? session.select(x, i) : x))} onDblClick={() => seekTime(seg.start_sec)}
                  >
                    <td>{seg.start_sec.toFixed(3)}</td><td>{seg.end_sec.toFixed(3)}</td>
                    <td style={{ background: colorOf(seg.class) }}>{seg.class}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section class="keys">
          <h3>Keys</h3>
          <dl>
            {COMMANDS.map(([k, what]) => <><dt>{k}</dt><dd>{what}</dd></>)}
            <dt>G</dt><dd>Start the next {group} here</dd>
            {schema.groupFields.map((f) => <><dt>{f.key}</dt><dd>Set the {f.name.toLowerCase()}</dd></>)}
          </dl>
          <p>Strips: click to jump and select. Hatched = needs review, red = overlap, dark = unlabelled.</p>
        </section>
      </div>

      {guide && <Guide schema={schema} canSend={canSend} onClose={closeGuide} />}

      {/* An explanation opens over the page, large enough to read and to see its pictures. */}
      {panel && !guide && (
        <div class="dialog" onClick={() => setPanel(null)}>
          <div class="explain" ref={explainBox} tabIndex={-1} role="dialog" aria-label={explained ? explained.id : 'How to choose'} onClick={(e) => e.stopPropagation()}>
            {explained
              ? <h2><kbd>{explained.key}</kbd><i style={{ background: explained.color }} />{explained.id}</h2>
              : <h2>How to choose</h2>}
            {explained
              ? <>
                  <Markdown source={explained.definition || 'This class has no definition.'} />
                  {explained.examples.map((ex) => (
                    <figure>
                      <img src={imageAddress(schemaUrl, ex.image)} alt={ex.caption} loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} />
                      <figcaption>{ex.caption}{ex.credit && <small> ({ex.credit})</small>}</figcaption>
                    </figure>
                  ))}
                </>
              : <Markdown source={schema.guide || 'This schema has no guide.'} />}
            <button class="primary" onClick={() => setPanel(null)}>Close</button>
            <p class="hint">Esc closes this.</p>
          </div>
        </div>
      )}

      {sending && state && (
        <div class="dialog" onClick={closeSending}>
          <div class="check" onClick={(e) => e.stopPropagation()}>
            <h3>Send {fileName(state.file)} to {PROJECT}</h3>
            {sending.step === 'ask' && (sent.empty ? <p>There are no labels to send yet.</p>
              : state.pending?.kind === 'open' ? <p>The {state.pending.cls} label is still open. Close it with E first, so it is in what you send.</p>
              : sent.problems.length > 0
              ? <>
                  <p>{PROJECT} would refuse these labels as they are now, so they are not sent:</p>
                  <ul>{sent.problems.map((p) => <li>{p.message} <small>({p.code})</small></li>)}</ul>
                  {mustSet && <p>To set what is not set: close this, go to that {group}, and use the panel at the top right. Your work is kept meanwhile, and "Download current labels" still works.</p>}
                </>
              : <>
                  {unfinished.length === 0 ? <p class="fine">Every {group} is labelled from start to end.</p>
                    : <>
                        <p>Send when the whole video is labelled. Parts are still unlabelled:</p>
                        <ul>{unfinished.map((u) => <li>{cap(group)} {String(u.game)}: {u.seconds.toFixed(1)} seconds unlabelled</li>)}</ul>
                        <p>"Next unlabelled" (Shift+→) jumps to them. You can also send as it is.</p>
                      </>}
                  {reminders.length > 0 && (
                    <>
                      <p>Not set yet:</p>
                      <ul>{reminders.map((r) => <li>{cap(group)} {String(r.game)}: {listed(r.fields.map((f) => `${f.name.toLowerCase()} is still ${valueName(f, f.default)}`))}</li>)}</ul>
                      <p>To set them, close this, go to that {group}, and use the panel at the top right. You can also send as it is.</p>
                    </>
                  )}
                  <p>The labels are sent under your code, {handle}. {PROJECT} keeps a private record that they came from your Discord account.</p>
                  <button class="primary" onClick={() => void sendNow()}>Send{unfinished.length || reminders.length ? ' as it is' : ''}</button>
                </>)}
            {sending.step === 'sending' && <p>Sending…</p>}
            {sending.step === 'received' && (
              <p class="fine">
                Received by {PROJECT} at {new Date(sending.at).toLocaleString()}: {sending.labels} label(s) in {sending.games} {group}(s). Thank you.
                {' '}{PROJECT} checks them against its own copy of the video before using them.
                If you change the labels later, send them again: each send is kept.
              </p>
            )}
            {sending.step === 'refused' && (
              <>
                <p class="error" role="alert">{sending.error}</p>
                {sending.problems.length > 0 && <ul>{sending.problems.map((p) => <li>{p.message} <small>({p.code})</small></li>)}</ul>}
                <button onClick={() => setSending({ step: 'ask' })}>Try again</button>
              </>
            )}
            {sending.step !== 'sending' && <button onClick={closeSending}>Close</button>}
            {sending.step !== 'sending' && <p>Esc closes this.</p>}
          </div>
        </div>
      )}

      {checking && state && (
        <div class="dialog" onClick={() => setChecking(false)}>
          <div class="check" onClick={(e) => e.stopPropagation()}>
            <h3>Before you send {fileName(state.file)}</h3>
            {sent.empty ? <p>There are no labels in this file yet.</p>
              : sent.problems.length === 0
              ? <p class="fine">Nothing found that {PROJECT} would refuse.</p>
              : <>
                  <p>{PROJECT} would refuse this file as it is now:</p>
                  <ul>{sent.problems.map((p) => <li>{p.message} <small>({p.code})</small></li>)}</ul>
                </>}
            {sent.gold && <p>This is a gold file. {cap(group)}s that would count as gold: {sent.gold.length ? sent.gold.join(', ') : 'none'} (a {group} counts when at most {GOLD_MAX_UNLABELLED_SEC} seconds of it are unlabelled).</p>}
            {state.pending?.kind === 'open' && <p>The open {state.pending.cls} label is not in the file until you close it with E.</p>}
            <p>
              These are the checks {PROJECT} makes before it imports a file. It also compares the frame rate, picture size and length
              with its own copy of the video, which this page cannot do. The file must be sent with exactly the name {fileName(state.file)}.
            </p>
            <button onClick={() => setChecking(false)}>Close</button>
            <p>Esc closes this.</p>
          </div>
        </div>
      )}

      {choosing && current && (
        <div class="dialog" onClick={() => choose(null)}>
          <div class={`chooser${choosing.values.length > LONG_LIST ? ' long' : ''}`} onClick={(e) => e.stopPropagation()}>
            <h3>{choosing.name} of {group} {current.game_number}</h3>
            {/* A long list is narrowed by typing: once something is typed, Enter takes the first one left. */}
            {choosing.values.length > LONG_LIST && (
              <input
                type="text" ref={typeBox} value={typed} placeholder="Type to find one" aria-label={`Find a ${choosing.name.toLowerCase()}`}
                onInput={(e) => setTyped(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') choose(null);
                  if (e.key === 'Tab') e.preventDefault(); // the keyboard stays in the box: the buttons are for clicking
                  if (e.key === 'Enter' && typed.trim() !== '' && offered[0]) pick(choosing, offered[0].id);
                }}
              />
            )}
            <div class="values">
              {offered.map((v) => (
                <button class={current[choosing.id] === v.id ? 'on' : ''} onClick={() => pick(choosing, v.id)}>{v.name}</button>
              ))}
              {offered.length === 0 && <p>Nothing matches.</p>}
            </div>
            <p>{choosing.values.length > LONG_LIST ? 'Type part of a name, then Enter takes the first one shown. ' : ''}Esc closes this.</p>
          </div>
        </div>
      )}
    </div>
  );
}

/** The address of an example image, or nothing if it cannot be built (the image is then not shown). */
function imageAddress(schemaUrl: string, image: string): string | undefined {
  try {
    return exampleUrl(schemaUrl, image);
  } catch {
    return undefined;
  }
}

// A schema key that is also a command would never reach its class. loadSchema
// refuses such a schema; this keeps the two lists from drifting apart unseen.
for (const [key] of COMMANDS) if (key.length === 1 && !commandFor(key)) throw new Error(`The key ${key} is listed as a command but is not reserved`);
