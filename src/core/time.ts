// Times in a label file are seconds from the video's start, stored to 4
// decimals (0.1 ms). That is fine enough to name one frame: frame = round(time * fps).
//
// Only times this tool's own edits create are rounded. A number read from a
// file is never rounded again (see "Never re-round a number on load" in CLAUDE.md).

const DECIMALS = 4;

/**
 * A time an edit creates, rounded as it is stored.
 *
 * Rounds the number's exact value to 4 decimals, and an exact half to the even
 * digit, which is what Python's round() does. The other label tools are
 * Python, and all of them must store the same time for the same frame.
 * (Math.round(x * 10000) / 10000 differs: at 59.94 fps it stores frame 21 as
 * 0.3504 where Python stores 0.3503.)
 */
export function roundTime(seconds: number): number {
  const rounded = Number(seconds.toFixed(DECIMALS)); // exact value; an exact half goes up
  const digits = Math.abs(seconds).toFixed(60).split('.')[1] ?? ''; // the exact decimal digits
  const exactHalf = digits[DECIMALS] === '5' && /^0*$/.test(digits.slice(DECIMALS + 1));
  if (!exactHalf) return rounded;
  const down = Number((Math.floor(Math.abs(seconds) * 10 ** DECIMALS) / 10 ** DECIMALS).toFixed(DECIMALS));
  const downIsEven = Number(digits[DECIMALS - 1]) % 2 === 0;
  const magnitude = downIsEven ? down : Number((down + 10 ** -DECIMALS).toFixed(DECIMALS));
  return seconds < 0 ? -magnitude : magnitude;
}

/** The stored time of a frame's start. */
export function frameTime(frame: number, fps: number): number {
  return roundTime(frame / fps);
}

/** The frame a stored time names. */
export function frameAt(seconds: number, fps: number): number {
  return Math.round(seconds * fps);
}
