// The checks RunItBack makes before it imports a label file, so the page can
// say what would be refused before the file is sent.
//
// This follows `check_label_file` in RunItBack's tools/import_labels.py, and
// is tested against the same shared cases (test/label_format/cases/import/).
// The problem codes are RunItBack's. When the two disagree, RunItBack's
// import is the one that decides; these checks only warn. The messages are
// this tool's own wording: a per-group field is called by its name where the
// schema gives one, since a labeller reads them, and by its id otherwise.
//
// It reads the JSON as it would be sent, not a loaded file, so it sees what
// RunItBack will see. It agrees with the Python on well-formed files, which
// is all the page gives it: a file is loaded (core/file.ts) and opened
// (openSession) first, and those refuse a file whose fields have the wrong
// type. On such a file the Python stops with an error, and this would not.

export type Role = 'training' | 'gold';

/** RunItBack's copy of the video. The page does not have it, and passes null. */
export interface VideoFacts {
  fps: number;
  duration_sec: number;
  resolution: [number, number];
}

export interface Problem {
  /** RunItBack's code for the problem. */
  code: string;
  message: string;
}

export const FORMAT = 1;
const EPS = 1e-6;
/** Frame rates closer than this are the same (59.94 and 60 are not). */
export const FPS_TOLERANCE = 0.01;
export const DURATION_TOLERANCE_SEC = 1.0;
/** A gold game counts as labelled with at most this much of it unlabelled. */
export const GOLD_MAX_UNLABELLED_SEC = 2.0;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);
const num = (v: unknown): number => (typeof v === 'number' ? v : NaN);
const t3 = (t: unknown) => `${num(t).toFixed(3)}s`;
const classOf = (segment: Json): unknown => ('class' in segment ? segment.class : (segment.scene_class ?? ''));
const byStart = (game: Json): Json[] => [...list(game.labels)].sort((a, b) => num(a.start_sec) - num(b.start_sec));
/** The file name without its last extension. */
const stem = (fileName: string) => fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');

/** Seconds of a game's [start_sec, end_sec) that no segment covers. */
export function unlabelledSec(game: Json): number {
  const start = num(game.start_sec);
  const end = num(game.end_sec);
  let covered = 0;
  let reach = start;
  for (const s of byStart(game)) {
    const a = Math.max(num(s.start_sec), reach);
    const b = Math.min(num(s.end_sec), end);
    if (b > a) {
      covered += b - a;
      reach = b;
    }
  }
  return Math.max(0, end - start - covered);
}

/** The game numbers that count as gold: labelled, with at most GOLD_MAX_UNLABELLED_SEC unlabelled. */
export function goldGamesCounted(data: unknown): unknown[] {
  return list(isObject(data) ? data.games : [])
    .filter((g) => list(g.labels).length > 0 && unlabelledSec(g) <= GOLD_MAX_UNLABELLED_SEC + EPS)
    .map((g) => g.game_number);
}

/** A per-group field of the schema, as far as the import looks at it. A schema's group field fits; so does a case's. */
export interface FieldRule {
  id: string;
  /** What a labeller reads. Used in the message when given. */
  name?: string;
  default: string;
  values: { id: string }[];
  required?: boolean;
}

/**
 * A group's per-group fields against the schema's: a value the field does not list, or a required one
 * not set. A missing key reads as the field's default. Required is checked only for a group with labels.
 */
export function fieldProblems(game: Json, groupFields: FieldRule[]): Problem[] {
  const problems: Problem[] = [];
  const n = game.game_number;
  for (const f of groupFields) {
    const value = Object.hasOwn(game, f.id) ? game[f.id] : f.default;
    if (!f.values.some((v) => v.id === value)) {
      problems.push({ code: 'field_value_not_in_schema', message: `game ${n}: ${f.name ?? f.id} is ${JSON.stringify(value)}, which the schema does not list` });
    } else if (f.required && value === f.default && list(game.labels).length > 0) {
      problems.push({ code: 'required_field_not_set', message: `game ${n}: ${f.name ?? f.id} is not set` });
    }
  }
  return problems;
}

/**
 * Every reason RunItBack would refuse to import `data` as `role`; empty when
 * there is none. `video` is RunItBack's copy of the video: with null, the
 * three comparisons against it are left out, because only RunItBack can make them.
 * `benchmarkVideoIds` are the videos RunItBack is measured on (none when not given).
 * `groupFields` are the schema's per-group fields; none are checked when it is empty.
 */
export function checkForImport(data: unknown, fileName: string, role: Role, video: VideoFacts | null, classes: string[], benchmarkVideoIds: string[] = [], groupFields: FieldRule[] = []): Problem[] {
  const problems: Problem[] = [];
  const add = (code: string, message: string) => problems.push({ code, message });
  const file: Json = isObject(data) ? data : {};
  const games = list(file.games);

  if ('format' in file && file.format !== FORMAT) add('format_unsupported', `format ${JSON.stringify(file.format)}; only format ${FORMAT} is read`);
  if (file.video_id !== stem(fileName)) add('video_id_not_file_name', `video_id ${JSON.stringify(file.video_id)} but the file is ${JSON.stringify(fileName)}`);

  for (const g of games) {
    const n = g.game_number;
    const segments = byStart(g);
    for (const s of segments) {
      if (!classes.includes(classOf(s) as string)) add('class_not_in_schema', `game ${n}: ${JSON.stringify(classOf(s))} at ${t3(s.start_sec)} is not a class`);
    }
    segments.slice(1).forEach((b, i) => {
      const a = segments[i];
      if (a && num(b.start_sec) < num(a.end_sec) - EPS) add('overlap', `game ${n}: segments at ${t3(a.start_sec)} and ${t3(b.start_sec)} overlap`);
    });
    for (const handle of Array.isArray(g.labelled_by) ? g.labelled_by : []) {
      if (String(handle).includes('@')) add('handle_looks_like_email', `game ${n}: labelled_by holds an email address; use a handle`);
    }
    for (const p of fieldProblems(g, groupFields)) problems.push(p);
  }

  const fileRole = file.role ?? null;
  if (fileRole !== null && fileRole !== role) add('role_mismatch', `the file's role is ${JSON.stringify(fileRole)}; it cannot be imported as ${role}`);

  const allYoutube = games.length > 0 && games.every((g) => g.mode === 'youtube');
  const missing = ['duration_sec', ...(allYoutube ? [] : ['fps', 'resolution'])].filter((k) => !(k in file));
  if (missing.length) add('video_properties_missing', `no ${missing.join(', ')}${allYoutube ? '' : ' (needed unless every game was labelled in YouTube mode)'}`);

  if (video) {
    if ('fps' in file && Math.abs(num(file.fps) - video.fps) > FPS_TOLERANCE) add('fps_mismatch', `labelled at ${file.fps} fps; RunItBack's copy is ${video.fps} fps`);
    const size = Array.isArray(file.resolution) ? file.resolution : [];
    if ('resolution' in file && !(size.length === 2 && size[0] === video.resolution[0] && size[1] === video.resolution[1])) {
      add('resolution_mismatch', `labelled at ${JSON.stringify(file.resolution)}; RunItBack's copy is ${JSON.stringify(video.resolution)}`);
    }
    if ('duration_sec' in file && Math.abs(num(file.duration_sec) - video.duration_sec) > DURATION_TOLERANCE_SEC) {
      add('duration_mismatch', `labelled on a ${num(file.duration_sec).toFixed(2)}s video; RunItBack's copy is ${video.duration_sec.toFixed(2)}s`);
    }
  }

  if (role === 'gold') {
    for (const g of games) {
      if (g.mode === 'youtube') add('gold_youtube_mode', `game ${g.game_number} was labelled in YouTube mode; gold is labelled frame-exact`);
    }
  }
  if (role === 'training' && typeof file.video_id === 'string' && benchmarkVideoIds.includes(file.video_id)) {
    add('benchmark_video', `${file.video_id} is a video RunItBack is measured on; it is never trained on (it may be imported as gold)`);
  }
  return problems;
}
