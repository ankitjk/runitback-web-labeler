// The copy of the labels kept in the browser, so a closed tab or a crash does
// not lose work. One copy per video. It is written after every change and
// never leaves the browser: only "Save" makes a file the person can send.
//
// The browser's storage is passed in, so this runs in Node for the tests.

import { loadFile, LoadError, saveFile, type LabelFile } from './file';

/** The part of the browser's localStorage this needs. */
export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Kept {
  file: LabelFile;
  /** When the copy was written, as an ISO date and time. */
  keptAt: string;
  /** True when a download of this exact copy was started. A page cannot tell whether the download finished. */
  inAFile: boolean;
}

/** A store whose keys can be listed, as the browser's localStorage can. */
export interface ListedStore extends Store {
  readonly length: number;
  key(index: number): string | null;
}

// Every site on the same host shares one store, so everything this page keeps starts with this.
const OURS = 'runitback-web-labeler:';
const LABELS = `${OURS}labels:`;
/** Where the handle is remembered. */
export const HANDLE_KEY = `${OURS}handle`;
const keyFor = (videoId: string) => `${LABELS}${videoId}`;

function ourKeys(store: ListedStore): string[] {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key !== null && key.startsWith(OURS)) keys.push(key);
  }
  return keys;
}

/** The videos that have a kept copy, readable or not. */
export function keptVideos(store: ListedStore): string[] {
  return ourKeys(store).filter((k) => k.startsWith(LABELS)).map((k) => k.slice(LABELS.length)).sort();
}

/**
 * Remove everything this page keeps in the store: every kept copy and the handle. Nothing that
 * another site on the same host keeps is touched. Returns how many items were removed.
 */
export function clearAll(store: ListedStore): number {
  const keys = ourKeys(store);
  for (const key of keys) store.removeItem(key);
  return keys.length;
}

/** Keep a copy. Throws when the browser refuses (storage full or turned off). */
export function keep(store: Store, file: LabelFile, keptAt: string, inAFile: boolean): void {
  store.setItem(keyFor(file.video_id), JSON.stringify({ keptAt, inAFile, file: saveFile(file) }));
}

/** The kept copy for a video, or null when there is none. A damaged copy is refused, not dropped. */
export function kept(store: Store, videoId: string): Kept | null {
  const text = store.getItem(keyFor(videoId));
  if (text === null) return null;
  const name = `the copy of ${videoId} kept in this browser`;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new LoadError(`${name}: it is not readable JSON`);
  }
  const record = data as { keptAt?: unknown; inAFile?: unknown; file?: unknown } | null;
  if (typeof record !== 'object' || record === null || typeof record.keptAt !== 'string') throw new LoadError(`${name}: it is not a kept copy`);
  const file = loadFile(record.file, name);
  if (file.video_id !== videoId) throw new LoadError(`${name}: it holds labels for ${file.video_id}`);
  return { file, keptAt: record.keptAt, inAFile: record.inAFile === true };
}

/**
 * When the kept copy for a video was last written, or null when there is none
 * or it cannot be read. Two tabs on one video share one copy: each compares
 * this with what it last wrote, so neither replaces the other's work unseen.
 */
export function keptAt(store: Store, videoId: string): string | null {
  try {
    const record: unknown = JSON.parse(store.getItem(keyFor(videoId)) ?? 'null');
    const at = typeof record === 'object' && record !== null ? (record as { keptAt?: unknown }).keptAt : null;
    return typeof at === 'string' ? at : null;
  } catch {
    return null;
  }
}

/**
 * The kept copy for a video as the text of a file, without checking it: the
 * way to get labels out when they can no longer be opened (a class the schema
 * dropped, another copy of the video, damage). Null when there is no copy.
 *
 * The labels are written as a label file is. If the copy cannot be read that
 * far, the stored text is returned as it is, so nothing is lost. No number is
 * re-rounded: the text is only parsed and written again.
 */
export function keptText(store: Store, videoId: string): { name: string; text: string } | null {
  const stored = store.getItem(keyFor(videoId));
  if (stored === null) return null;
  const name = `${videoId}.json`;
  try {
    const record: unknown = JSON.parse(stored);
    const file = typeof record === 'object' && record !== null ? (record as { file?: unknown }).file : undefined;
    if (typeof file === 'object' && file !== null) return { name, text: `${JSON.stringify(file, null, 2)}\n` };
  } catch {
    // Not JSON: fall through to the stored text.
  }
  return { name, text: stored };
}

/** True when two label files hold the same thing. */
export function sameFile(a: LabelFile, b: LabelFile): boolean {
  return fileText(a) === fileText(b);
}

export function forget(store: Store, videoId: string): void {
  store.removeItem(keyFor(videoId));
}

/** The text of a label file as it is written to disk, and the name the format requires for it. */
export function fileText(file: LabelFile): string {
  return `${JSON.stringify(saveFile(file), null, 2)}\n`;
}
export const fileName = (file: LabelFile) => `${file.video_id}.json`;
