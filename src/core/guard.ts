// The watch on which video YouTube's embedded player is showing.
//
// The embedded player can move to another video by itself: its "More videos"
// panel when paused, the suggestions when a video ends. A label made then
// would be for the wrong video, or at the wrong time. The page cannot stop the
// click, so it watches what the player reports, and this module decides what
// to do. It is a plain function of what the player reported, so every case is
// tested without a player.
//
// - watching: the player reports the video being labelled. The frame it is on
//   is remembered.
// - away: it reports another video, or does not say which. No change is
//   accepted. The right video is asked for again, and again if it does not come.
// - returning: it reports the right video again, but just after loading it
//   reports time 0 and may be playing. Still no change is accepted, until it
//   is paused on the remembered frame.

export interface Reading {
  /** The id of the video the player says it is showing, or null when it does not say. */
  showing: string | null;
  /** The frame the player reports being on. */
  frame: number;
  state: 'playing' | 'paused' | 'other';
}

export interface Guard {
  phase: 'watching' | 'away' | 'returning';
  /** The video being labelled. */
  wanted: string;
  /** The frame the player was on when it last showed that video, settled. */
  frame: number;
  /** What the player showed instead, for the message. Null when it did not say. */
  other: string | null;
  /** When the player was last told to do something (milliseconds), so it is not told on every tick. */
  askedAt: number;
  /** How many times the right video was asked for since the player left it. */
  asked: number;
}

/** What the page should tell the player, or the session, after a reading. */
export type Act = 'none' | 'stop' | 'load' | 'play' | 'settle' | 'resume';

/** Ask for the right video again when it has not come after this long. */
export const RELOAD_MS = 4000;
/** Repeat "play" or "pause and seek" when the player has not followed after this long. */
export const NUDGE_MS = 700;

export function watch(wanted: string): Guard {
  return { phase: 'watching', wanted, frame: 0, other: null, askedAt: 0, asked: 0 };
}

/** True when changes may be accepted and the player's time may be believed. */
export const trusted = (g: Guard) => g.phase === 'watching';

/**
 * The next state after a reading, and what to do:
 * - stop: accept no change, and load the right video at `frame` (the first `load`).
 * - load: load the right video at `frame` again.
 * - play: tell the player to play (a loaded video that has not started reports no usable time).
 * - settle: pause, and seek to `frame`.
 * - resume: the right video is paused on `frame`; accept changes again.
 */
export function check(g: Guard, r: Reading, now: number): { guard: Guard; act: Act } {
  const right = r.showing === g.wanted;
  if (g.phase === 'watching') {
    if (right) return { guard: r.frame === g.frame ? g : { ...g, frame: r.frame }, act: 'none' };
    return { guard: { ...g, phase: 'away', other: r.showing, askedAt: now, asked: 1 }, act: 'stop' };
  }
  if (!right) {
    const away: Guard = g.phase === 'away' ? g : { ...g, phase: 'away', other: r.showing };
    if (g.phase === 'away' && now - g.askedAt < RELOAD_MS) return { guard: away, act: 'none' };
    return { guard: { ...away, askedAt: now, asked: g.asked + 1 }, act: 'load' };
  }
  // The right video is reported again. It counts only when paused on the remembered frame.
  const returning: Guard = g.phase === 'returning' ? g : { ...g, phase: 'returning', askedAt: 0 };
  if (r.state === 'paused' && r.frame === g.frame) return { guard: { ...g, phase: 'watching', other: null, askedAt: 0, asked: 0 }, act: 'resume' };
  if (now - returning.askedAt < NUDGE_MS) return { guard: returning, act: 'none' };
  return { guard: { ...returning, askedAt: now }, act: r.state === 'other' ? 'play' : 'settle' };
}
