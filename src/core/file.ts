// Loading and saving a label file (label format 1).
//
// Three rules shape this file:
// - Fields this tool does not use are kept, at file, game and segment level.
// - A number read from a file is never rounded again.
// - A file that breaks the format is refused with an error naming the rule;
//   it is never repaired silently.
//
// So a loaded file is the JSON it was read from, checked, with one change:
// the oldest files call a segment's class `scene_class`, which becomes `class`
// (when a segment has both, `class` is the one kept, as in the other tools).
//
// What is refused here is what makes a file unreadable. Overlapping segments
// and gaps are allowed in a loaded file: older files have them, and the edits
// are how they are fixed.

import type { Segment } from './segments';

/** A group of labels (the format calls the list `games`). Other fields are kept as they are. */
export interface Game {
  game_number: number;
  start_sec: number;
  end_sec: number;
  labels: Segment[];
  [field: string]: unknown;
}

export interface LabelFile {
  video_id: string;
  games: Game[];
  [field: string]: unknown;
}

/** The newest format this tool reads and writes. A file with no `format` is a legacy format-1 file. */
export const FORMAT = 1;

/** A file was refused. The message names where and which rule. */
export class LoadError extends Error {}

/** A deep copy of JSON data. Numbers are copied as they are, never re-rounded. */
function copy<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copy) as T;
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)])) as T;
  return value;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const ROLES = ['training', 'gold'];

/**
 * Check parsed JSON and return it as a label file. The input is not changed.
 * `name` is the file's name, used in error messages.
 */
export function loadFile(data: unknown, name = 'label file'): LabelFile {
  try {
    return checked(data);
  } catch (error) {
    if (error instanceof LoadError) throw new LoadError(`${name}: ${error.message}`);
    throw error;
  }
}

function checked(data: unknown): LabelFile {
  if (!isObject(data)) throw new LoadError('Not a label file: the top level must be an object');
  if ('role' in data && !ROLES.includes(data.role as string)) {
    throw new LoadError(`\`role\` is ${JSON.stringify(data.role)}; it must be "training" or "gold"`);
  }
  if ('format' in data && data.format !== FORMAT) {
    throw new LoadError(`This file is format ${JSON.stringify(data.format)}; this tool reads format ${FORMAT} only`);
  }
  if (typeof data.video_id !== 'string' || data.video_id === '') throw new LoadError('Not a label file: `video_id` must be a non-empty string');
  if (!Array.isArray(data.games)) throw new LoadError('Not a label file: `games` must be a list');

  const games = data.games.map((g: unknown, gi): Game => {
    const where = `games[${gi}]`;
    if (!isObject(g)) throw new LoadError(`${where} must be an object`);
    if (!isNumber(g.game_number)) throw new LoadError(`${where}: \`game_number\` must be a number`);
    for (const key of ['start_sec', 'end_sec'] as const) {
      if (!isNumber(g[key])) throw new LoadError(`${where} (game ${g.game_number}): \`${key}\` must be a number`);
    }
    if (!Array.isArray(g.labels)) throw new LoadError(`${where} (game ${g.game_number}): \`labels\` must be a list`);
    const labels = g.labels.map((s: unknown, si): Segment => {
      const at = `${where}.labels[${si}] (game ${g.game_number})`;
      if (!isObject(s)) throw new LoadError(`${at} must be an object`);
      if (!isNumber(s.start_sec) || !isNumber(s.end_sec)) throw new LoadError(`${at}: \`start_sec\` and \`end_sec\` must be numbers`);
      if (s.end_sec <= s.start_sec) throw new LoadError(`${at}: \`end_sec\` (${s.end_sec}) must be after \`start_sec\` (${s.start_sec})`);
      const { scene_class, ...rest } = s;
      const cls = 'class' in s ? s.class : scene_class;
      if (typeof cls !== 'string' || cls === '') throw new LoadError(`${at}: \`class\` must be a non-empty string`);
      return { ...copy(rest), start_sec: s.start_sec, end_sec: s.end_sec, class: cls };
    });
    return { ...copy(g), labels } as Game;
  });
  return { ...copy(data), games } as LabelFile;
}

/** The JSON to write for a label file: everything it holds, unknown fields included. */
export function saveFile(file: LabelFile): Record<string, unknown> {
  return copy(file);
}
