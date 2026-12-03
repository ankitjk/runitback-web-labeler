// YouTube addresses. A label file is named after the video's id, and a file
// this tool creates records the watch address as its `video_path`.

const ID = /^[A-Za-z0-9_-]{11}$/;

/** True for a video id on its own, with no address around it. */
export const bareId = (input: string): boolean => ID.test(input.trim());

/**
 * The video id in a YouTube address (watch, youtu.be, embed, shorts, live). Null if there is none.
 * An id on its own is not an address: people paste what the browser's address bar shows.
 */
export function videoId(input: string): string | null {
  const text = input.trim();
  const match =
    /^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(text)
    ?? /^(?:https?:\/\/)?youtu\.be\/([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(text);
  return match?.[1] ?? null;
}

export function watchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

// ---- Stream quality ----------------------------------------------------------------

/** YouTube's names for the quality of the stream it is showing, lowest first. */
const QUALITIES = ['tiny', 'small', 'medium', 'large', 'hd720', 'hd1080', 'hd1440', 'hd2160', 'hd2880', 'highres'];
const HEIGHTS: Record<string, string> = { tiny: '144p', small: '240p', medium: '360p', large: '480p', hd720: '720p', hd1080: '1080p', hd1440: '1440p', hd2160: '2160p', hd2880: '2880p' };

const rank = (name: string | null | undefined) => (name ? QUALITIES.indexOf(name) : -1);

/** True when the name is one of YouTube's quality names. The player also says "unknown", or nothing, before it has a stream. */
export const knownQuality = (name: string | null | undefined): name is string => rank(name) >= 0;

/** True when the stream is known to be below 720p. An unknown quality is not called low. */
export function lowQuality(name: string | null | undefined): boolean {
  return knownQuality(name) && rank(name) < rank('hd720');
}

/** A quality as people know it: "medium (360p)". */
export const qualityLabel = (name: string) => (HEIGHTS[name] ? `${name} (${HEIGHTS[name]})` : name);

/**
 * The lowest quality seen so far, given what was recorded before and what the
 * player shows now. A name that is not a quality never replaces one that is;
 * it is recorded only when there is nothing better to record.
 */
export function lowestQuality(recorded: string | null | undefined, now: string | null | undefined): string | undefined {
  const before = recorded || undefined;
  if (!now) return before;
  if (before === undefined) return now;
  if (!knownQuality(now)) return before;
  if (!knownQuality(before)) return now;
  return rank(now) < rank(before) ? now : before;
}
