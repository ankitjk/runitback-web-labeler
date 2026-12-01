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

import type { Game, LabelFile } from './file';
import type { GroupField } from './schema';
import { cut, describe, EditError, label, moveEdge, remove, segmentAt, setClass, type Segment } from './segments';

export type Pending =
  | { kind: 'open'; start: number; cls: string } // a label started with a class key, not yet closed
  | { kind: 'mark'; start: number } // a mark: the next class key labels from here to the playhead
  | { kind: 'change'; index: number } // the next class key changes this segment's class
  | null;

export interface Session {
  file: LabelFile;
  /** Index of the group (game) being edited: the one the playhead is in. */
  game: number;
  pending: Pending;
  /** Index of the selected segment in the current group, or null. */
  selected: number | null;
  /** The groups as they were before each change, newest last. */
  undo: { game: number; games: Game[] }[];
  /** What just happened, for the status line. */
  message: string;
  /** How many changes have been made or undone since the session began (for knowing whether there is unsaved work). */
  changes: number;
}

export function startSession(file: LabelFile): Session {
  return { file, game: 0, pending: null, selected: null, undo: [], message: 'Ready. Press a class key to start labelling.', changes: 0 };
}

/** A new file for a video: one group covering all of it. */
export function newFile(videoId: string, videoPath: string, duration: number, fields: GroupField[]): LabelFile {
  return { video_id: videoId, video_path: videoPath, format: 1, games: [newGroup(1, 0, duration, fields)] };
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

function withGames(s: Session, games: Game[], changes: Partial<Session>): Session {
  return { ...s, file: { ...s.file, games }, undo: [...s.undo, { game: s.game, games: s.file.games }], changes: s.changes + 1, ...changes };
}

/** Run an edit on the current group's segments. A refused edit changes nothing but the message. */
function apply(s: Session, edit: (segments: Segment[]) => Segment[], message: string, selectAt: number | null = null): Session {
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
  return withGames(s, games, { selected, message, pending: s.pending?.kind === 'change' ? null : s.pending });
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
  const p = s.pending;
  if (p?.kind === 'change') {
    const old = currentGroup(s).labels[p.index];
    const cleared = { ...s, pending: null };
    if (!old) return say(cleared, 'That segment is gone');
    return apply(cleared, (segments) => setClass(segments, p.index, cls), `Changed ${describe(old)} to ${cls}`, old.start_sec);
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
  return apply(s, (segments) => remove(segments, t.index), `Deleted ${describe(old)}`);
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
  return withGames(closed, next, { game: next.length - 1, pending: null, selected: null, message: `New ${name} ${number} started at ${t3(now)}.` });
}

/** Set a once-per-group value (a schema's group field) on the current group. */
export function setGroupField(s: Session, field: GroupField, value: string): Session {
  if (!field.values.some((v) => v.id === value)) return say(s, `${JSON.stringify(value)} is not a value of ${field.name}`);
  const games = s.file.games.map((g, i) => (i === s.game ? { ...g, [field.id]: value } : g));
  return withGames(s, games, { message: `${field.name} set to ${value}` });
}

export function undo(s: Session): Session {
  const last = s.undo[s.undo.length - 1];
  if (!last) return say(s, 'Nothing to undo');
  const rest = s.undo.slice(0, -1);
  return { ...s, file: { ...s.file, games: last.games }, game: last.game, undo: rest, pending: null, selected: null, changes: s.changes + 1, message: `Undone (${rest.length} more change(s) can be undone)` };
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
  return { ...next, game: i, selected: null, pending: null, message: `Now in ${name} ${to?.game_number ?? ''}.${note}` };
}

/** Labelled seconds per class in a group. */
export function secondsByClass(group: Game): Map<string, number> {
  const out = new Map<string, number>();
  for (const seg of group.labels) out.set(seg.class, (out.get(seg.class) ?? 0) + seg.end_sec - seg.start_sec);
  return out;
}
