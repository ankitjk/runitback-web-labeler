import { describe, expect, it } from 'vitest';
import { frameAt, frameTime, roundTime } from './time';

describe('stored times', () => {
  it('rounds to 4 decimals', () => {
    expect(roundTime(437.1166666666667)).toBe(437.1167);
    expect(roundTime(12.3)).toBe(12.3);
  });

  it('rounds as Python does, so every tool stores the same time for a frame', () => {
    // Values checked against Python's round(x, 4).
    expect(frameTime(21, 60000 / 1001)).toBe(0.3503); // 0.35035 is stored just below the half
    expect(roundTime(0.03125)).toBe(0.0312); // an exact half goes to the even digit
    expect(roundTime(0.09375)).toBe(0.0938);
    expect(roundTime(-0.03125)).toBe(-0.0312);
    expect(roundTime(2.675)).toBe(2.675);
    expect(roundTime(1.00005)).toBe(1.0001); // stored just above the half
  });

  it('gives a frame its stored start time at 60 fps', () => {
    expect(frameTime(742, 60)).toBe(12.3667);
    expect(frameTime(841, 60)).toBe(14.0167);
    expect(frameTime(0, 60)).toBe(0);
  });

  it('names the same frame again from the stored time, for every frame of a 10-minute video', () => {
    for (const fps of [24, 25, 30, 50, 60, 30000 / 1001, 60000 / 1001]) {
      for (let frame = 0; frame < fps * 600; frame++) {
        if (frameAt(frameTime(frame, fps), fps) !== frame) {
          throw new Error(`frame ${frame} at ${fps} fps does not survive being stored`);
        }
      }
    }
  });
});
