import { describe, expect, it } from 'vitest';
import { check, NUDGE_MS, RELOAD_MS, trusted, watch, type Guard, type Reading } from '../src/core/guard';

const MINE = 'abcDEF12345';
const OTHER = 'zzzzzzzzzzz';
const at = (showing: string | null, frame: number, state: Reading['state'] = 'paused'): Reading => ({ showing, frame, state });
/** Feed readings one after another, 100 ms apart unless a time is given. */
function run(g: Guard, readings: [Reading, number?][]): { guard: Guard; acts: string[] } {
  const acts: string[] = [];
  let now = 1000;
  for (const [r, t] of readings) {
    now = t ?? now + 100;
    const next = check(g, r, now);
    g = next.guard;
    acts.push(next.act);
  }
  return { guard: g, acts };
}
const watchingAt = (frame: number) => check(watch(MINE), at(MINE, frame, 'playing'), 0).guard;

describe('the watch on which video the player shows', () => {
  it('remembers the frame while the right video shows', () => {
    const { guard, acts } = run(watch(MINE), [[at(MINE, 10, 'playing')], [at(MINE, 250)]]);
    expect(acts).toEqual(['none', 'none']);
    expect(guard.frame).toBe(250);
    expect(trusted(guard)).toBe(true);
  });

  it('stops at once when another video shows, and does not take its time as the place to return to', () => {
    const { guard, acts } = run(watchingAt(250), [[at(OTHER, 3, 'playing')], [at(OTHER, 9, 'playing')]]);
    expect(acts).toEqual(['stop', 'none']);
    expect(guard).toMatchObject({ phase: 'away', frame: 250, other: OTHER });
    expect(trusted(guard)).toBe(false);
  });

  it('stops when the player does not say which video it shows', () => {
    const { guard, acts } = run(watchingAt(250), [[at(null, 251)]]);
    expect(acts).toEqual(['stop']);
    expect(guard).toMatchObject({ phase: 'away', frame: 250, other: null });
  });

  it('asks for the right video again when it does not come back', () => {
    const { guard, acts } = run(watchingAt(250), [[at(OTHER, 3), 1000], [at(OTHER, 3), 1000 + RELOAD_MS - 1], [at(OTHER, 3), 1000 + RELOAD_MS], [at(OTHER, 3), 1000 + 2 * RELOAD_MS]]);
    expect(acts).toEqual(['stop', 'none', 'load', 'load']);
    expect(guard.asked).toBe(3);
  });

  it('does not resume on the first reading of the right video: it reports time 0 then', () => {
    const { guard, acts } = run(watchingAt(250), [[at(OTHER, 3)], [at(MINE, 0, 'other')]]);
    expect(acts).toEqual(['stop', 'play']);
    expect(trusted(guard)).toBe(false);
  });

  it('does not resume while playing, nor paused on another frame, even one frame away', () => {
    const { guard, acts } = run(watchingAt(250), [[at(OTHER, 3), 1000], [at(MINE, 250, 'playing'), 2000], [at(MINE, 251, 'paused'), 3000], [at(MINE, 249, 'paused'), 4000]]);
    expect(acts).toEqual(['stop', 'settle', 'settle', 'settle']);
    expect(trusted(guard)).toBe(false);
  });

  it('resumes when the right video is paused on the remembered frame', () => {
    const { guard, acts } = run(watchingAt(250), [[at(OTHER, 3), 1000], [at(MINE, 0, 'other'), 2000], [at(MINE, 262, 'playing'), 3000], [at(MINE, 250, 'paused'), 3100]]);
    expect(acts).toEqual(['stop', 'play', 'settle', 'resume']);
    expect(guard).toMatchObject({ phase: 'watching', frame: 250, other: null, asked: 0 });
  });

  it('holds at frame 0 too: a video left at its start is not resumed while unstarted or playing', () => {
    const { acts } = run(watch(MINE), [[at(MINE, 0)], [at(OTHER, 40, 'playing')], [at(MINE, 0, 'other'), 5000], [at(MINE, 0, 'playing'), 6000], [at(MINE, 0, 'paused'), 6100]]);
    expect(acts).toEqual(['none', 'stop', 'play', 'settle', 'resume']);
  });

  it('does not tell the player the same thing on every tick', () => {
    const { acts } = run(watchingAt(250), [[at(OTHER, 3), 1000], [at(MINE, 300, 'playing'), 2000], [at(MINE, 301, 'playing'), 2010], [at(MINE, 302, 'playing'), 2000 + NUDGE_MS]]);
    expect(acts).toEqual(['stop', 'settle', 'none', 'settle']);
  });

  it('goes back to asking when the other video shows again during the return', () => {
    const { guard, acts } = run(watchingAt(250), [[at(OTHER, 3), 1000], [at(MINE, 0, 'other'), 2000], [at(OTHER, 5, 'playing'), 2100], [at(OTHER, 5, 'playing'), 2200]]);
    expect(acts).toEqual(['stop', 'play', 'load', 'none']);
    expect(guard.phase).toBe('away');
  });
});
