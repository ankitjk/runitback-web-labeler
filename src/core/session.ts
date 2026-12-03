// A labelling session: the label file being edited, and what the person is in
// the middle of. Every key press in the page becomes one function here, which
// returns the next session and a message for the status line. Nothing here
// touches the browser, so the whole editing behaviour is tested in Node.
//
// The behaviour follows the desktop labeller this tool is modelled on:
// - A class key starts an open label at the playhead. Moving on and pressing
//   another class key closes it there and opens the next (continuous mode).
// - A mark, then a class key, labels the stretch from the mark to the playhead.
// - Change, cut, move-edge and delete act on the selected segment, or else
//   the one under the playhead. They are refused while a label is open.
// - Every change can be undone.
//
// Times passed in (`now`) are stored times: the caller has already rounded them.

import { LoadError, type Game, type LabelFile } from './file';
import type { GroupField, Schema } from './schema';
import { lowestQuality } from './youtube';
import { cut, describe, EditError, label, moveEdge, remove, segmentAt, setClass, type Segment } from './segments';

export type Pending =
  | { kind: 'open'; start: number; cls: string } // a label started with a class key, not yet closed
  | { kind: 'mark'; start: number } // a mark: the next class key labels from here to the playhead
  | { kind: 'change'; index: number } // the next class key changes this segment's class
  | null;

/**
 * Who is editing, and on what. The format has the web labeller record this on
 * every game it edits (its README, "Written by the web labeller").
 */
export interface Recorder {
  /** The name the person chose. Never an email or a real name: the files are public. */
  handle: string;
  mode: 'local' | 'youtube';
  /** Length of the video in seconds, as the player reports it. */
  duration: number;
  /** The frame rate the times are stored at. Written to the file in local mode only: YouTube's player does not report it. */
  fps: number;
  /** Where the rate came from: measured from the video, given by the link, chosen by the person, or none of these yet (a default nobody confirmed). */
  fpsFrom: 'video' | 'project' | 'person' | 'unset';
  /** YouTube mode: the quality of the stream the player shows now, in YouTube's names. Null on a local file. */
  quality: string | null;
  /** YouTube mode: the lowest quality shown since the last change (the person may have found the frame on a worse stream than the one showing when the key was pressed). */
  qualitySeen: string | null;
  /** [width, height] of the video. Null in YouTube mode: the player does not report it. */
  resolution: [number, number] | null;
}

export interface Session {
  file: LabelFile;
  by: Recorder;
  /** Index of the group (game) being edited: the one the playhead is in. */
  game: number;
  pending: Pending;
  /** Index of the selected segment in the current group, or null. */
  selected: number | null;
  /** The file as it was before each change, newest last. */
  undo: { game: number; file: LabelFile }[];
  /** What just happened, for the status line. */
  message: string;
  /** Set while no change is accepted (the player is showing another video): why, and what was pending and had to be dropped. */
  stopped: { reason: string; dropped: string } | null;
  /** How many changes have been made or undone since the session began (for knowing whether there is unsaved work). */
  changes: number;
}

export function startSession(file: LabelFile, by: Recorder): Session {
  return { file, by, stopped: null, game: 0, pending: null, selected: null, undo: [], message: 'Ready. Press a class key to start labelling.', changes: 0 };
}

/** A new file for a video: one group covering all of it. */
export function newFile(videoId: string, videoPath: string, duration: number, fields: GroupField[]): LabelFile {
  return { video_id: videoId, video_path: videoPath, format: 1, duration_sec: duration, games: [newGroup(1, 0, duration, fields)] };
}

function newGroup(number: number, start: number, end: number, fields: GroupField[]): Game {
  const group: Game = { game_number: number, start_sec: start, end_sec: end, labels: [] };
  for (const f of fields) group[f.id] = f.default;
  return group;
}

export function currentGroup(s: Session): Game {
  const g = s.file.games[s.game];
  if (!g) throw new Error(`There is no group number ${s.game}`);
  return g;
}

const t3 = (t: number) => `${t.toFixed(3)}s`;
const say = (s: Session, message: string): Session => ({ ...s, message });

/** A game this session changed: its mode and the handle are recorded on it. */
function stamped(game: Game, by: Recorder, times: boolean): Game {
  const recorded = typeof game.youtube_quality === 'string' ? game.youtube_quality : undefined;
  const before = Array.isArray(game.labelled_by) ? (game.labelled_by as string[]) : [];
  const mode = (times && by.mode === 'youtube') || game.mode === 'youtube' ? 'youtube' : 'local';
  // The lowest stream quality shown while times of this game were made or moved on YouTube.
  const quality = times && by.mode === 'youtube' ? lowestQuality(recorded, lowestQuality(by.qualitySeen, by.quality)) : undefined;
  return {
    ...game,
    ...(quality === undefined ? {} : { youtube_quality: quality }),
    // The format's rule: "youtube" if any segment of the game was made or moved
    // on YouTube, since then its times cannot all be trusted to the frame. An
    // edit that makes or moves no time (a class change, a delete) leaves it.
    mode,
    labelled_by: before.includes(by.handle) ? before : [...before, by.handle],
  };
}

/**
 * Put changed games into the file. Each game that differs from before gets the
 * mode and handle, and the file gets what is known about the video if it does
 * not say yet. Undo takes all of it back, since it restores the whole file.
 * `times` says whether the change made or moved a segment's time.
 *
 * On a local file the frame rate is written into the file as a fact about the
 * video, so a change is refused until the rate was measured or chosen.
 */
function withGames(s: Session, games: Game[], changes: Partial<Session>, times: boolean): Session {
  if (s.stopped !== null) return refusedWhileStopped(s);
  if (s.by.mode === 'local' && s.by.fpsFrom === 'unset' && !('fps' in s.file)) {
    return say(s, "Nothing was changed: the video's frame rate could not be measured. Choose it under the video first.");
  }
  const file: LabelFile = { ...s.file, games: games.map((g, i) => (g === s.file.games[i] ? g : stamped(g, s.by, times))) };
  if (!('duration_sec' in file)) file.duration_sec = s.by.duration;
  if (s.by.mode === 'local') {
    if (!('fps' in file)) file.fps = s.by.fps;
    if (s.by.resolution !== null && !('resolution' in file)) file.resolution = s.by.resolution;
  }
  // What was seen up to this change is now recorded (when it made a time), so the watch starts again.
  const by = times ? { ...s.by, qualitySeen: s.by.quality } : s.by;
  return { ...s, by, file, undo: [...s.undo, { game: s.game, file: s.file }], changes: s.changes + 1, ...changes };
}

/** Use another frame rate. Only possible before the first change, so every time in a session is on one grid. */
export function setFrameRate(s: Session, fps: number): Session {
  if (s.changes > 0 || 'fps' in s.file) return say(s, 'The frame rate cannot change once labelling has begun');
  if (s.by.fpsFrom === 'project') return say(s, "The frame rate comes from the link and cannot be changed here");
  return { ...s, by: { ...s.by, fps, fpsFrom: 'person' }, message: `Frame rate set to ${Math.round(fps * 1000) / 1000}.` };
}

/**
 * The frame rate to label at, from what is known: the rate measured from a
 * local file, and the rate the link gives. YouTube's player reports
 * no rate. When the two disagree the video is refused: it is not the copy the
 * project means.
 */
export function chooseRate(mode: Recorder['mode'], measured: number | null, project: number | null): Pick<Recorder, 'fps' | 'fpsFrom'> {
  const shown = (r: number) => Math.round(r * 1000) / 1000;
  if (mode === 'local' && measured !== null) {
    if (project !== null && Math.abs(project - measured) > 0.01) {
      throw new LoadError(`This copy of the video has ${shown(measured)} frames per second, and the link says ${shown(project)}. Download the copy the project asks for.`);
    }
    return { fps: measured, fpsFrom: 'video' };
  }
  if (project !== null) return { fps: project, fpsFrom: 'project' };
  return { fps: 60, fpsFrom: 'unset' };
}

/** Record the quality of the stream the YouTube player shows now. */
export function setQuality(s: Session, quality: string | null): Session {
  if (s.by.quality === quality) return s;
  return { ...s, by: { ...s.by, quality, qualitySeen: lowestQuality(s.by.qualitySeen, quality) ?? null } };
}

/** Accept no change until `resume`: the player is not showing the video being labelled. Anything pending is dropped, and `resume` says so. */
export function stop(s: Session, reason: string): Session {
  if (s.stopped !== null) return { ...s, stopped: { ...s.stopped, reason }, message: reason };
  const p = s.pending;
  const dropped = p?.kind === 'open' ? ` The open ${p.cls} label from ${t3(p.start)} was dropped: start it again.` : p?.kind === 'mark' ? ` The mark at ${t3(p.start)} was dropped.` : p?.kind === 'change' ? ' The class change was cancelled.' : '';
  return { ...s, stopped: { reason, dropped }, pending: null, message: reason };
}

export function resume(s: Session, message: string): Session {
  return s.stopped === null ? s : { ...s, stopped: null, message: `${message}${s.stopped.dropped}` };
}

const refusedWhileStopped = (s: Session) => say(s, `Nothing was changed: ${s.stopped?.reason ?? ''}`);

const MODES = ['local', 'youtube'];
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** How far the player's length may be from the file's. Players report a length a little off the true one. */
export const DURATION_TOLERANCE = 1;

/**
 * Start a session on a loaded label file, after checking that the file agrees
 * with what the person is doing: this video, this schema, this mode, this copy
 * of the video. A file that disagrees is refused with an error naming the
 * file and the rule. Nothing is repaired or guessed.
 */
export function openSession(file: LabelFile, name: string, videoId: string, schema: Schema, by: Recorder): Session {
  const refuse = (why: string): never => {
    throw new LoadError(`${name}: ${why}`);
  };
  if (file.video_id !== videoId) refuse(`these labels are for video ${file.video_id}, not ${videoId}, the video you chose`);
  if (file.games.length === 0) refuse(`the file has no ${schema.groupName}s`);
  if (file.role === 'gold' && by.mode === 'youtube') {
    refuse('this is a gold file, and gold labels are never edited on the YouTube player. Open a downloaded copy of the video instead.');
  }
  const classes = new Set(schema.classes.map((c) => c.id));
  for (const g of file.games) {
    const where = `${schema.groupName} ${g.game_number}`;
    if ('mode' in g && !MODES.includes(g.mode as string)) refuse(`${where}: \`mode\` is ${JSON.stringify(g.mode)}; it must be "local" or "youtube"`);
    if (file.role === 'gold' && g.mode === 'youtube') refuse(`${where} was labelled on the YouTube player, so the file cannot be gold`);
    if ('labelled_by' in g && !(Array.isArray(g.labelled_by) && g.labelled_by.every((h) => typeof h === 'string' && h !== ''))) {
      refuse(`${where}: \`labelled_by\` must be a list of handles`);
    }
    if ('youtube_quality' in g && (typeof g.youtube_quality !== 'string' || g.youtube_quality === '')) refuse(`${where}: \`youtube_quality\` must be one of YouTube's quality names`);
    if (Array.isArray(g.labelled_by) && g.labelled_by.some((h) => String(h).includes('@'))) {
      refuse(`${where}: \`labelled_by\` holds an email address. Label files are public: replace it with a handle before opening the file.`);
    }
    for (const seg of g.labels) {
      if (!classes.has(seg.class)) refuse(`${where}: the class ${JSON.stringify(seg.class)} is not in the schema "${schema.project}". Is this the right schema?`);
    }
    for (const f of schema.groupFields) {
      if (Object.hasOwn(g, f.id) && !f.values.some((v) => v.id === g[f.id])) refuse(`${where}: ${JSON.stringify(g[f.id])} is not a value of ${f.name} in the schema "${schema.project}"`);
    }
  }
  if ('duration_sec' in file) {
    const d = file.duration_sec;
    if (!isNum(d)) refuse('`duration_sec` must be a number');
    else if (Math.abs(d - by.duration) > DURATION_TOLERANCE) refuse(`it was labelled on a video ${d}s long, and this one is ${by.duration}s long. Is this the same video?`);
  }
  if ('fps' in file) {
    const f = file.fps;
    if (!isNum(f) || f <= 0) refuse('`fps` must be a number above 0');
    else if (Math.abs(f - by.fps) > 0.01) {
      if (by.fpsFrom === 'video') refuse(`it was labelled at ${f} frames per second, and this copy of the video has ${by.fps}. Download the same copy it was labelled on.`);
      if (by.fpsFrom === 'project') refuse(`it was labelled at ${f} frames per second, and the link says ${by.fps}. One of the two is wrong: ask the project.`);
    }
  }
  if ('resolution' in file) {
    const r = file.resolution;
    if (!(Array.isArray(r) && r.length === 2 && r.every(isNum))) refuse('`resolution` must be [width, height]');
    else if (by.resolution !== null && (r[0] !== by.resolution[0] || r[1] !== by.resolution[1])) {
      refuse(`it was labelled on a ${r[0]}x${r[1]} copy of the video, and this copy is ${by.resolution[0]}x${by.resolution[1]}. Download the same copy it was labelled on.`);
    }
  }
  // The file's own rate is the grid its times are on, so it is the one used.
  const fps = isNum(file.fps) ? file.fps : by.fps;
  return { ...startSession(file, { ...by, fps }), message: `Opened ${name}.` };
}

/** Run an edit on the current group's segments. A refused edit changes nothing but the message. */
function apply(s: Session, edit: (segments: Segment[]) => Segment[], message: string, selectAt: number | null = null, times = true): Session {
  const group = currentGroup(s);
  let labels: Segment[];
  try {
    labels = edit(group.labels);
  } catch (error) {
    if (error instanceof EditError) return say(s, error.message);
    throw error;
  }
  let selected: number | null = null;
  if (selectAt !== null) {
    try {
      selected = segmentAt(labels, selectAt);
    } catch {
      selected = null;
    }
  }
  const games = s.file.games.map((g, i) => (i === s.game ? { ...g, labels } : g));
  // A pending class change names a segment by its place in the list, which an
  // edit may have moved: drop it, or the next class key could hit another segment.
  return withGames(s, games, { selected, message, pending: s.pending?.kind === 'change' ? null : s.pending }, times);
}

/** The segment an edit acts on: the selected one, else the one under the playhead. */
function target(s: Session, now: number): { index: number } | { message: string } {
  const labels = currentGroup(s).labels;
  if (s.selected !== null && s.selected < labels.length) return { index: s.selected };
  try {
    const index = segmentAt(labels, now);
    return index === null ? { message: 'No segment selected and none under the playhead' } : { index };
  } catch (error) {
    if (error instanceof EditError) return { message: error.message };
    throw error;
  }
}

function openMessage(p: { start: number; cls: string }): string {
  return `A ${p.cls} label is open from ${t3(p.start)}: E closes it here, Esc drops it.`;
}

function closeOpen(s: Session, end: number): Session {
  if (s.pending?.kind !== 'open') return s;
  const { start, cls } = s.pending;
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  return apply(s, (segments) => label(segments, start, end, cls), `Closed: ${t3(lo)}-${t3(hi)} = ${cls}`);
}

/** A class key. What it does depends on what is pending. */
export function pressClass(s: Session, cls: string, now: number): Session {
  if (s.stopped !== null) return refusedWhileStopped(s);
  const p = s.pending;
  if (p?.kind === 'change') {
    const old = currentGroup(s).labels[p.index];
    const cleared = { ...s, pending: null };
    if (!old) return say(cleared, 'That segment is gone');
    return apply(cleared, (segments) => setClass(segments, p.index, cls), `Changed ${describe(old)} to ${cls}`, old.start_sec, false);
  }
  if (p?.kind === 'mark') {
    // The mark is used up even if the edit is refused: a mark left behind
    // would make a later class key label everything back to it.
    const start = Math.min(p.start, now);
    const end = Math.max(p.start, now);
    return apply({ ...s, pending: null }, (segments) => label(segments, start, end, cls), `Labelled ${t3(start)}-${t3(end)} as ${cls}`, start);
  }
  if (p?.kind === 'open' && p.cls === cls) return say(s, `Still labelling: ${cls} (started at ${t3(p.start)})`);
  const closed = p?.kind === 'open' ? closeOpen(s, now) : s;
  const note = p?.kind === 'open' && closed.file === s.file ? `${closed.message}. ` : '';
  return { ...closed, pending: { kind: 'open', start: now, cls }, message: `${note}Labelling: ${cls} from ${t3(now)}. Press another class key where it ends.` };
}

/** Set a mark at the playhead. An open label is closed here first. */
export function mark(s: Session, now: number): Session {
  if (s.stopped !== null) return refusedWhileStopped(s);
  const closed = closeOpen(s, now);
  return { ...closed, pending: { kind: 'mark', start: now }, message: `Mark at ${t3(now)}. Move to the other end and press a class key. Esc cancels.` };
}

/** Close the open label at the playhead. */
export function close(s: Session, now: number): Session {
  if (s.pending?.kind === 'open') return { ...closeOpen(s, now), pending: null };
  if (s.pending?.kind === 'mark') return say(s, `Mark at ${t3(s.pending.start)}: press a class key to label from it to here.`);
  return say(s, 'No open label. Press a class key to start one, or S to set a mark.');
}

/** The next class key changes the target segment's class. */
export function startChange(s: Session, now: number): Session {
  if (s.stopped !== null) return refusedWhileStopped(s);
  if (s.pending?.kind === 'open') return say(s, openMessage(s.pending));
  const t = target(s, now);
  if ('message' in t) return say(s, t.message);
  const seg = currentGroup(s).labels[t.index];
  return { ...s, pending: { kind: 'change', index: t.index }, selected: t.index, message: `Change ${seg ? describe(seg) : 'the segment'} to: press a class key (Esc cancels)` };
}

/** Cut the segment under the playhead in two at the playhead. */
export function cutHere(s: Session, now: number): Session {
  if (s.pending?.kind === 'open') return say(s, openMessage(s.pending));
  let index: number | null;
  try {
    index = segmentAt(currentGroup(s).labels, now);
  } catch (error) {
    if (error instanceof EditError) return say(s, error.message);
    throw error;
  }
  const old = index === null ? undefined : currentGroup(s).labels[index];
  if (index === null || !old) return say(s, `No segment under the playhead at ${t3(now)}`);
  const at = index;
  return apply(s, (segments) => cut(segments, at, now), `Cut ${describe(old)} at ${t3(now)}`, now);
}

/** Move the target segment's start or end to the playhead. */
export function moveEdgeHere(s: Session, edge: 'start' | 'end', now: number): Session {
  if (s.pending?.kind === 'open') return say(s, openMessage(s.pending));
  const t = target(s, now);
  if ('message' in t) return say(s, t.message);
  const old = currentGroup(s).labels[t.index];
  if (!old) return say(s, 'That segment is gone');
  return apply(s, (segments) => moveEdge(segments, t.index, edge, now), `Moved the ${edge} of ${describe(old)} to ${t3(now)}`, edge === 'start' ? now : old.start_sec);
}

/** Delete the target segment, leaving its time unlabelled. */
export function removeTarget(s: Session, now: number): Session {
  if (s.pending?.kind === 'open') return say(s, openMessage(s.pending));
  const t = target(s, now);
  if ('message' in t) return say(s, t.message);
  const old = currentGroup(s).labels[t.index];
  if (!old) return say(s, 'That segment is gone');
  return apply(s, (segments) => remove(segments, t.index), `Deleted ${describe(old)}`, null, false);
}

/** Drop the open label, mark or pending change, and clear the selection. */
export function cancel(s: Session): Session {
  const p = s.pending;
  const what = p?.kind === 'open' ? `open ${p.cls} label` : p?.kind === 'mark' ? 'mark' : p?.kind === 'change' ? 'class change' : null;
  return { ...s, pending: null, selected: null, message: what ? `Cancelled the ${what}` : 'Selection cleared' };
}

export function select(s: Session, index: number | null): Session {
  const labels = currentGroup(s).labels;
  const pending = s.pending?.kind === 'change' ? null : s.pending; // it was aimed at the old selection
  if (index === null || !labels[index]) return { ...s, selected: null, pending };
  const seg = labels[index];
  return { ...s, selected: index, pending, message: `Selected ${seg ? describe(seg) : ''}: C, [, ], Delete act on it. Esc clears.` };
}

/**
 * End the last group at the playhead and start the next one there. Groups are
 * contiguous, so every moment of the video belongs to one. `name` is what the
 * schema calls a group.
 */
export function startNextGroup(s: Session, now: number, duration: number, fields: GroupField[], name: string): Session {
  const closed = s.pending?.kind === 'open' ? { ...closeOpen(s, now), pending: null } : s;
  const games = closed.file.games;
  const last = games[games.length - 1];
  if (!last || closed.game !== games.length - 1) return say(closed, `A new ${name} can only start after the last one. Move into the last ${name} first.`);
  if (now <= last.start_sec) return say(closed, `The ${name} would be empty: move past its start (${t3(last.start_sec)}) first.`);
  const late = last.labels.find((seg) => seg.end_sec > now + 1e-6);
  if (late) return say(closed, `${describe(late)} runs past here. Start the next ${name} after the last label of this one.`);
  const number = Math.max(...games.map((g) => g.game_number)) + 1;
  const end = Math.max(duration, now);
  const next = [...games.slice(0, -1), { ...last, end_sec: now }, newGroup(number, now, end, fields)];
  return withGames(closed, next, { game: next.length - 1, pending: null, selected: null, message: `New ${name} ${number} started at ${t3(now)}.` }, false);
}

/** Set a once-per-group value (a schema's group field) on the current group. */
export function setGroupField(s: Session, field: GroupField, value: string): Session {
  if (!field.values.some((v) => v.id === value)) return say(s, `${JSON.stringify(value)} is not a value of ${field.name}`);
  const now = Object.hasOwn(currentGroup(s), field.id) ? currentGroup(s)[field.id] : field.default;
  if (now === value) return say(s, `${field.name} is already ${value}`);
  const games = s.file.games.map((g, i) => (i === s.game ? { ...g, [field.id]: value } : g));
  return withGames(s, games, { message: `${field.name} set to ${value}` }, false);
}

/**
 * The group fields a group still has at the schema's default. A new group starts with the default,
 * so these are the ones most likely not chosen yet: the page reminds the person of them. Nothing is refused.
 */
export function fieldsAtDefault(group: Game, fields: GroupField[]): GroupField[] {
  return fields.filter((f) => (Object.hasOwn(group, f.id) ? group[f.id] : f.default) === f.default);
}

export function undo(s: Session): Session {
  if (s.stopped !== null) return refusedWhileStopped(s);
  const last = s.undo[s.undo.length - 1];
  if (!last) return say(s, 'Nothing to undo');
  const rest = s.undo.slice(0, -1);
  return { ...s, file: last.file, game: last.game, undo: rest, pending: null, selected: null, changes: s.changes + 1, message: `Undone (${rest.length} more change(s) can be undone)` };
}

/**
 * The unlabelled stretches of a file, in order of time: every part of a group that no label covers.
 * A stretch shorter than `shortest` seconds does not count: less than a frame cannot be labelled.
 */
export function unlabelledParts(file: LabelFile, shortest: number): { start: number; end: number }[] {
  const parts: { start: number; end: number }[] = [];
  for (const g of file.games) {
    let covered = g.start_sec; // everything in the group before this is labelled
    for (const seg of [...g.labels].sort((x, y) => x.start_sec - y.start_sec)) {
      if (seg.start_sec - covered >= shortest) parts.push({ start: covered, end: seg.start_sec });
      covered = Math.max(covered, seg.end_sec);
    }
    if (g.end_sec - covered >= shortest) parts.push({ start: covered, end: g.end_sec });
  }
  return parts.sort((x, y) => x.start - y.start);
}

/**
 * Where the next unlabelled stretch starts: the first one that starts after `after`, or, when
 * there is none, the first one in the file (`wrapped`). Null when nothing is unlabelled.
 */
export function nextUnlabelled(file: LabelFile, after: number, shortest: number): { time: number; wrapped: boolean } | null {
  const starts = unlabelledParts(file, shortest).map((p) => p.start);
  const first = starts[0];
  if (first === undefined) return null;
  const next = starts.find((t) => t > after);
  return next === undefined ? { time: first, wrapped: true } : { time: next, wrapped: false };
}

/**
 * The jump to an unlabelled part: the session as it is after the jump, and the time to show
 * (null when there is no jump). From inside an unlabelled part it goes to that part's start, so
 * the hole a deleted label leaves is reached first; from its start, or from a label, it goes to
 * the next part that starts later, and after the last one back to the first. `near` is how far before a part's start the player may sit and
 * still be at it: a player does not always land on the frame it was sent to.
 * No label changes. The jump is refused while a label is open, or a mark or a change is pending,
 * because moving to another group would close or drop it.
 */
export function jumpToUnlabelled(s: Session, now: number, near: number, shortest: number, name: string): { session: Session; time: number | null } {
  const stay = (message: string) => ({ session: { ...s, message }, time: null });
  if (s.pending?.kind === 'open') return stay(`Close the open ${s.pending.cls} label with E, or drop it with Esc, before jumping.`);
  if (s.pending) return stay('Finish what you started, or cancel it with Esc, before jumping.');
  // Stored times are rounded to 4 decimals, so two neighbouring frames can be up to 0.00005 s further apart than a frame.
  const reach = near + 1e-4;
  const parts = unlabelledParts(s.file, shortest);
  // Sitting at any part's start, or just before it, is being at that part: two parts touch where a group ends.
  const atAStart = parts.some((p) => Math.abs(p.start - now) <= reach);
  // The last part takes its own end, as the last group does.
  const inside = atAStart ? undefined : parts.find((p, i) => p.start < now && (now < p.end || i === parts.length - 1));
  if (inside) return { session: { ...follow(s, inside.start, name), message: `At ${inside.start.toFixed(3)}s, where this unlabelled part starts.` }, time: inside.start };
  const gap = nextUnlabelled(s.file, now + reach, shortest);
  if (!gap) return stay(`Nothing is unlabelled: every ${name} is labelled from its start to its end.`);
  const at = `${gap.time.toFixed(3)}s`;
  const message = gap.wrapped && Math.abs(gap.time - now) <= reach ? `This is where the only unlabelled part starts, ${at}.`
    : gap.wrapped ? `No unlabelled part starts after here. Back at the first one, ${at}.`
    : `At ${at}, where the next unlabelled part starts.`;
  return { session: { ...follow(s, gap.time, name), message }, time: gap.time };
}

/** Index of the group covering a time: start <= t < end. The last group also takes its own end. */
export function groupAt(file: LabelFile, t: number): number | null {
  const i = file.games.findIndex((g) => g.start_sec <= t && t < g.end_sec);
  if (i >= 0) return i;
  const last = file.games.length - 1;
  const g = file.games[last];
  return g && t >= g.end_sec ? last : null;
}

/**
 * Follow the playhead into another group. Nothing pending carries over, or a
 * label could be written into a group it does not belong to: an open label
 * is closed at the end of the group it was started in (when the playhead
 * moved forward out of it), and a mark or pending change is dropped.
 */
export function follow(s: Session, t: number, name: string): Session {
  const i = groupAt(s.file, t);
  if (i === null || i === s.game) return s;
  const from = currentGroup(s);
  const to = s.file.games[i];
  let next = s;
  let note = '';
  const p = s.pending;
  if (p?.kind === 'open' && i > s.game && from.end_sec > p.start) {
    next = closeOpen(s, from.end_sec);
    note = next.file === s.file ? ` The open ${p.cls} label was dropped (${next.message}).` : ` The open ${p.cls} label was closed at the end of ${name} ${from.game_number}.`;
  } else if (p?.kind === 'open') note = ` The open ${p.cls} label was dropped.`;
  else if (p?.kind === 'mark') note = ' The mark was dropped.';
  // The lowest quality seen belongs to the group it was seen in.
  return { ...next, by: { ...next.by, qualitySeen: next.by.quality }, game: i, selected: null, pending: null, message: `Now in ${name} ${to?.game_number ?? ''}.${note}` };
}

/** Labelled seconds per class in a group. */
export function secondsByClass(group: Game): Map<string, number> {
  const out = new Map<string, number>();
  for (const seg of group.labels) out.set(seg.class, (out.get(seg.class) ?? 0) + seg.end_sec - seg.start_sec);
  return out;
}
