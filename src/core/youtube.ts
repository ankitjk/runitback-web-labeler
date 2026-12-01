// YouTube addresses. A label file is named after the video's id, and a file
// this tool creates records the watch address as its `video_path`.

const ID = /^[A-Za-z0-9_-]{11}$/;

/** The video id in a YouTube address (watch, youtu.be, embed, shorts, live), or a bare id. Null if there is none. */
export function videoId(input: string): string | null {
  const text = input.trim();
  if (ID.test(text)) return text;
  const match =
    /^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(text)
    ?? /^(?:https?:\/\/)?youtu\.be\/([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(text);
  return match?.[1] ?? null;
}

export function watchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}
