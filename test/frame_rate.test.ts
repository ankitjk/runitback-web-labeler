import { describe, expect, it } from 'vitest';
import { rateFromFrameTimes } from '../src/ui/players';

const frames = (fps: number, picks: number[]) => picks.map((n) => Math.round((n / fps) * 1e6) / 1e6); // times to a microsecond
const run = Array.from({ length: 40 }, (_, i) => i + 7);

describe('finding a frame rate from presented frame times', () => {
  it.each([24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60])('tells %f apart from its neighbours', (fps) => {
    expect(rateFromFrameTimes(frames(fps, run))).toBe(fps);
  });

  it('is not thrown by skipped frames', () => {
    expect(rateFromFrameTimes(frames(60, [0, 1, 2, 4, 5, 6, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20]))).toBe(60);
  });

  it('gives an unusual rate as measured', () => {
    expect(rateFromFrameTimes(frames(48, run))).toBe(48);
    expect(rateFromFrameTimes(frames(15, run))).toBe(15);
  });

  it('gives nothing from too few frames', () => {
    expect(rateFromFrameTimes([0, 0.0167, 0.0333])).toBeNull();
  });
});
