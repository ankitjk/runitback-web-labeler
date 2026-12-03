// The videos that must not be labelled as training data, and why: RunItBack
// publishes the list beside its schema (label_format/schemas/runitback/videos.json;
// the shape is in test/label_format/README.md, "Videos not to label"). A
// labeller is stopped here, before the work, not at RunItBack's import.
//
// The list is outside input, like the schema: it is checked, and one that
// breaks its shape is refused, so a broken list never reads as "nothing is
// blocked".

export const LIST_FORMAT = 1;

/** The list was refused. The message names what is wrong. */
export class VideoListError extends Error {}

export interface VideoList {
  /** For each reason id, the sentence to show a labeller, in the order to show them. */
  reasons: Map<string, string>;
  /** For each listed video, its reason ids. */
  videos: Map<string, string[]>;
}

// A video may be labelled as gold although it is kept for testing or is measured on: gold is never
// trained on. These are the two reasons a gold file is not stopped by.
const NOT_FOR_GOLD = ['gold', 'benchmark'];
/** The reason RunItBack's import knows by its own code (`benchmark_video`). */
const BENCHMARK = 'benchmark';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Check parsed JSON and return it as a list. `name` is used in error messages. */
export function loadVideoList(data: unknown, name = 'video list'): VideoList {
  const fail = (what: string): never => {
    throw new VideoListError(`${name}: ${what}`);
  };
  if (!isObject(data)) return fail('the top level must be an object');
  if (data.list_format !== LIST_FORMAT) return fail(`\`list_format\` is ${JSON.stringify(data.list_format)}; this tool reads list format ${LIST_FORMAT} only`);
  if (!isObject(data.reasons)) return fail('`reasons` must be an object');
  const reasons = new Map<string, string>();
  for (const [id, sentence] of Object.entries(data.reasons)) {
    if (typeof sentence !== 'string' || sentence.trim() === '') return fail(`reasons.${id} must be a sentence`);
    reasons.set(id, sentence);
  }
  if (!Array.isArray(data.videos)) return fail('`videos` must be a list');
  const videos = new Map<string, string[]>();
  data.videos.forEach((v: unknown, i: number) => {
    if (!isObject(v) || typeof v.video_id !== 'string' || v.video_id === '') return fail(`videos[${i}] must have a video_id`);
    if (!Array.isArray(v.reasons) || v.reasons.length === 0 || !v.reasons.every((r) => typeof r === 'string' && r !== '')) return fail(`videos[${i}] (${v.video_id}) must list one or more reasons`);
    if (videos.has(v.video_id)) return fail(`videos[${i}] (${v.video_id}) is listed twice`);
    videos.set(v.video_id, v.reasons as string[]);
  });
  return { reasons, videos };
}

/**
 * Why a video may not be labelled, as sentences for the labeller; empty when it may. The whole id
 * is compared, case included. `goldFile` is true when the labels being opened are a gold file:
 * that is how gold is made, so a video kept for testing or measured on does not stop it.
 * A reason this code has never heard of stops the video too.
 */
export function blockedReasons(list: VideoList, videoId: string, goldFile = false): string[] {
  const ids = (list.videos.get(videoId) ?? []).filter((id) => !(goldFile && NOT_FOR_GOLD.includes(id)));
  // In the list's own order; a reason with no sentence still stops the video.
  const known = [...list.reasons.keys()].filter((id) => ids.includes(id)).map((id) => list.reasons.get(id) ?? '');
  const unknown = ids.filter((id) => !list.reasons.has(id)).map((id) => `RunItBack lists it as not to be labelled (${id}).`);
  return [...known, ...unknown];
}

/** The videos RunItBack is measured on, for its import check `benchmark_video`. */
export function benchmarkVideoIds(list: VideoList): string[] {
  return [...list.videos].filter(([, reasons]) => reasons.includes(BENCHMARK)).map(([id]) => id);
}
