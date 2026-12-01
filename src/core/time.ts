// Times in a label file are seconds from the video's start, stored to 4
// decimals (0.1 ms). That is fine enough to name one frame: frame = round(time * fps).
//
// Only times this tool's own edits create are rounded. A number read from a
// file is never rounded again (see "Never re-round a number on load" in CLAUDE.md).

const DECIMALS = 4;
const SCALE = 10 ** DECIMALS;

/** A time an edit creates, rounded as it is stored. */
export function roundTime(seconds: number): number {
  return Math.round(seconds * SCALE) / SCALE;
}

/** The stored time of a frame's start. */
export function frameTime(frame: number, fps: number): number {
  return roundTime(frame / fps);
}

/** The frame a stored time names. */
export function frameAt(seconds: number, fps: number): number {
  return Math.round(seconds * fps);
}
