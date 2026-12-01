// The five edits of label format 1, on one game's list of segments.
//
// Every edit returns a new list, sorted by start, and leaves its input alone,
// or throws EditError saying why it was refused. No edit leaves an overlap.
// The rules are label format 1's (test/label_format/README.md); the shared
// cases in test/label_format/cases/edits hold this file to them.
//
// `source` says who decided a segment's class:
// - "human" on a segment a person creates, changes the class of, or moves an
//   edge of (both segments meeting at that edge);
// - unchanged on a piece left over from a cut or trimmed by a new label:
//   nobody judged that piece, so it keeps every field it had.
// Fields this tool does not know are carried along untouched.

/** A labelled stretch of video: [start_sec, end_sec) has `class`. Other fields are kept as they are. */
export interface Segment {
  start_sec: number;
  end_sec: number;
  class: string;
  [field: string]: unknown;
}

/** An edit was refused. The message says why, for the person editing. */
export class EditError extends Error {}

/** Two times closer than this are the same moment. */
export const EPS = 1e-6;

const OWN_FIELDS = new Set(['start_sec', 'end_sec', 'class']);

const sorted = (segments: Segment[]): Segment[] =>
  [...segments].sort((a, b) => a.start_sec - b.start_sec || a.end_sec - b.end_sec);

export const describe = (s: Segment): string => `${s.class} ${s.start_sec.toFixed(3)}-${s.end_sec.toFixed(3)}s`;

/** Part of a segment, keeping its class and all its fields, source included. */
const piece = (s: Segment, start: number, end: number): Segment => ({ ...s, start_sec: start, end_sec: end });

/** The segment after a person judged it: source "human", other fields kept. */
const decided = (s: Segment, changes: Partial<Segment>): Segment => ({ ...s, ...changes, source: 'human' }) as Segment;

/** No extra fields except, at most, source "human". Only plain segments join. */
function plain(s: Segment): boolean {
  const extra = Object.keys(s).filter((k) => !OWN_FIELDS.has(k));
  return extra.length === 0 || (extra.length === 1 && s.source === 'human');
}

/** Index of the segment covering time t (start <= t < end), or null. Refused if two cover it. */
export function segmentAt(segments: Segment[], t: number): number | null {
  const hits = segments.flatMap((s, i) => (s.start_sec - EPS <= t && t < s.end_sec - EPS ? [i] : []));
  if (hits.length > 1) throw new EditError(`Two segments overlap at ${t.toFixed(3)}s; label over the overlap to fix it first`);
  return hits[0] ?? null;
}

/** Pairs of segments that cover the same time. A list made by these edits has none. */
export function overlaps(segments: Segment[]): [Segment, Segment][] {
  const ordered = sorted(segments);
  const found: [Segment, Segment][] = [];
  ordered.forEach((a, i) => {
    for (const b of ordered.slice(i + 1)) {
      if (b.start_sec >= a.end_sec - EPS) break;
      found.push([a, b]);
    }
  });
  return found;
}

/** Add seg to others, joined with a touching plain segment of the same class. */
function joinNeighbours(others: Segment[], seg: Segment): Segment[] {
  if (!plain(seg)) return sorted([...others, seg]);
  let start = seg.start_sec;
  let end = seg.end_sec;
  const kept: Segment[] = [];
  for (const s of others) {
    const joinable = s.class === seg.class && plain(s);
    if (joinable && Math.abs(s.end_sec - seg.start_sec) <= EPS) start = s.start_sec;
    else if (joinable && Math.abs(s.start_sec - seg.end_sec) <= EPS) end = s.end_sec;
    else kept.push(s);
  }
  return sorted([...kept, { start_sec: start, end_sec: end, class: seg.class, source: 'human' }]);
}

/**
 * Label [start, end) as cls, replacing whatever covered that time.
 * A segment crossing an edge of the span is trimmed; a longer one is cut around it.
 * Covering exactly one whole segment relabels that segment and keeps its fields.
 */
export function label(segments: Segment[], start: number, end: number, cls: string): Segment[] {
  [start, end] = [Math.min(start, end), Math.max(start, end)];
  if (end - start <= EPS) throw new EditError('Nothing to label: the start and end are the same moment');
  const touching = segments.filter((s) => s.start_sec < end - EPS && s.end_sec > start + EPS);
  const only = touching[0];
  if (touching.length === 1 && only && only.class === cls && only.start_sec <= start + EPS && only.end_sec >= end - EPS) {
    throw new EditError(`Already ${cls} (${describe(only)}); nothing changed`);
  }
  const out: Segment[] = [];
  const swallowed: Segment[] = [];
  for (const s of segments) {
    if (s.end_sec <= start + EPS || s.start_sec >= end - EPS) {
      out.push(s);
      continue;
    }
    if (s.start_sec >= start - EPS && s.end_sec <= end + EPS) swallowed.push(s);
    if (s.start_sec < start - EPS) out.push(piece(s, s.start_sec, start));
    if (s.end_sec > end + EPS) out.push(piece(s, end, s.end_sec));
  }
  const whole = swallowed.length === 1 ? swallowed[0] : undefined;
  const made: Segment = whole
    ? decided(whole, { start_sec: start, end_sec: end, class: cls })
    : { start_sec: start, end_sec: end, class: cls, source: 'human' };
  return joinNeighbours(out, made);
}

/** Give segment `index` another class: source becomes "human", other fields are kept. */
export function setClass(segments: Segment[], index: number, cls: string): Segment[] {
  const s = at(segments, index);
  if (s.class === cls) throw new EditError(`Already ${cls}; nothing changed`);
  return joinNeighbours(segments.filter((_, i) => i !== index), decided(s, { class: cls }));
}

/** Cut segment `index` in two at time t. Both pieces keep its class and every field. */
export function cut(segments: Segment[], index: number, t: number): Segment[] {
  const s = at(segments, index);
  if (!(s.start_sec + EPS < t && t < s.end_sec - EPS)) {
    throw new EditError(`${t.toFixed(3)}s is not inside ${describe(s)}; nothing to cut`);
  }
  return sorted([...segments.filter((_, i) => i !== index), piece(s, s.start_sec, t), piece(s, t, s.end_sec)]);
}

/** Remove segment `index`. Its time is left unlabelled. */
export function remove(segments: Segment[], index: number): Segment[] {
  at(segments, index);
  return segments.filter((_, i) => i !== index);
}

/**
 * Move segment `index`'s start or end to time t. The segment sharing that edge
 * moves with it, and both become source "human".
 */
export function moveEdge(segments: Segment[], index: number, edge: 'start' | 'end', t: number): Segment[] {
  if (edge !== 'start' && edge !== 'end') throw new Error(`edge must be 'start' or 'end', not ${JSON.stringify(edge)}`);
  const s = at(segments, index);
  const old = edge === 'start' ? s.start_sec : s.end_sec;
  if (Math.abs(t - old) <= EPS) throw new EditError(`The ${edge} is already at ${t.toFixed(3)}s`);
  const [newStart, newEnd] = edge === 'start' ? [t, s.end_sec] : [s.start_sec, t];
  if (newEnd - newStart <= EPS) throw new EditError(`Moving the ${edge} to ${t.toFixed(3)}s would leave ${describe(s)} empty`);

  // The neighbour across this edge: it ends where s starts, or starts where s ends.
  const shares = segments.flatMap((o, i) =>
    i !== index && Math.abs((edge === 'start' ? o.end_sec : o.start_sec) - old) <= EPS ? [i] : [],
  );
  if (shares.length > 1) throw new EditError(`Several segments meet at ${old.toFixed(3)}s; fix the overlap first`);
  const out = [...segments];
  out[index] = decided(s, { start_sec: newStart, end_sec: newEnd });
  const j = shares[0];
  if (j !== undefined) {
    const n = at(segments, j);
    const [nStart, nEnd] = edge === 'start' ? [n.start_sec, t] : [t, n.end_sec];
    if (nEnd - nStart <= EPS) {
      throw new EditError(`Moving the ${edge} to ${t.toFixed(3)}s would swallow ${describe(n)}; delete it or label over it instead`);
    }
    out[j] = decided(n, { start_sec: nStart, end_sec: nEnd });
  }
  out.forEach((o, i) => {
    if (i === index || i === j) return;
    if (o.start_sec < newEnd - EPS && o.end_sec > newStart + EPS) {
      throw new EditError(`Moving the ${edge} to ${t.toFixed(3)}s would run into ${describe(o)}; label over it instead`);
    }
  });
  return sorted(out);
}

function at(segments: Segment[], index: number): Segment {
  const s = segments[index];
  if (!s) throw new EditError(`There is no segment number ${index}`);
  return s;
}

/** An edit as the shared cases write it. `at` picks the segment covering that time. */
export type Edit =
  | { op: 'label'; start: number; end: number; class: string }
  | { op: 'set_class'; at: number; class: string }
  | { op: 'cut'; at: number }
  | { op: 'move_edge'; at: number; edge: 'start' | 'end'; to: number }
  | { op: 'delete'; at: number };

const OPS = ['label', 'set_class', 'cut', 'move_edge', 'delete'];

export function applyEdit(segments: Segment[], edit: Edit): Segment[] {
  // An unknown edit is a mistake in the caller, not a refused edit.
  if (!OPS.includes(edit.op)) throw new Error(`Unknown edit ${JSON.stringify(edit.op)}`);
  if (edit.op === 'label') return label(segments, edit.start, edit.end, edit.class);
  const index = segmentAt(segments, edit.at);
  if (index === null) throw new EditError(`No segment at ${edit.at.toFixed(3)}s`);
  switch (edit.op) {
    case 'set_class':
      return setClass(segments, index, edit.class);
    case 'cut':
      return cut(segments, index, edit.at);
    case 'move_edge':
      return moveEdge(segments, index, edit.edge, edit.to);
    case 'delete':
      return remove(segments, index);
  }
}
