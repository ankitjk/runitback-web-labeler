// The checks for YouTube mode: the recorded stream quality, the frame rate a
// project's link supplies, and stopping while the player shows another video.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadSchema } from '../src/core/schema';
import {
  chooseRate, close, currentGroup, cutHere, mark, newFile, openSession, pressClass, resume, setFrameRate, setQuality, startChange, startSession, stop, undo,
  type Recorder, type Session,
} from '../src/core/session';
import { readRate, snapFrame } from '../src/core/time';
import { knownQuality, lowestQuality, lowQuality, qualityLabel } from '../src/core/youtube';

const schema = loadSchema(JSON.parse(readFileSync(new URL('./fixtures/schema.json', import.meta.url), 'utf8')), 'schema.json');
const ID = 'abcDEF12345';
const youtube: Recorder = { handle: 'ada', mode: 'youtube', duration: 100, fps: 60, fpsFrom: 'unset', quality: 'hd1080', qualitySeen: 'hd1080', resolution: null };
const local: Recorder = { handle: 'ada', mode: 'local', duration: 100, fps: 60, fpsFrom: 'video', quality: null, qualitySeen: null, resolution: [1920, 1080] };
const fresh = (by: Recorder): Session => startSession(newFile(ID, `https://www.youtube.com/watch?v=${ID}`, by.duration, schema.groupFields), by);
const span = (s: Session, cls: string, from: number, to: number) => close(pressClass(s, cls, from), to);

describe('stream quality names', () => {
  it('calls a stream low only when it is known to be below 720p', () => {
    for (const q of ['tiny', 'small', 'medium', 'large']) expect(lowQuality(q)).toBe(true);
    for (const q of ['hd720', 'hd1080', 'hd2160', 'highres', 'unknown', '', null, undefined]) expect(lowQuality(q)).toBe(false);
    expect(knownQuality('unknown')).toBe(false);
    expect(qualityLabel('medium')).toBe('medium (360p)');
    expect(qualityLabel('highres')).toBe('highres');
  });

  it('keeps the lowest quality seen, and never lets a non-quality replace a quality', () => {
    expect(lowestQuality(undefined, 'hd1080')).toBe('hd1080');
    expect(lowestQuality('hd1080', 'medium')).toBe('medium');
    expect(lowestQuality('medium', 'hd1080')).toBe('medium');
    expect(lowestQuality('medium', 'unknown')).toBe('medium');
    expect(lowestQuality('unknown', 'hd720')).toBe('hd720');
    expect(lowestQuality(undefined, 'unknown')).toBe('unknown');
    expect(lowestQuality('hd720', null)).toBe('hd720');
    expect(lowestQuality(undefined, null)).toBeUndefined();
  });
});

describe('youtube_quality on a game', () => {
  it('is the lowest quality shown at any edit of the game on YouTube', () => {
    let s = span(fresh(youtube), 'idle', 0, 5);
    expect(currentGroup(s).youtube_quality).toBe('hd1080');
    s = span(setQuality(s, 'medium'), 'chopping', 5, 9);
    expect(currentGroup(s).youtube_quality).toBe('medium');
    s = span(setQuality(s, 'hd1080'), 'stirring', 9, 12);
    expect(currentGroup(s).youtube_quality).toBe('medium');
  });

  it('is not written on a local file, nor on a game that stays local', () => {
    const made = span(fresh(local), 'idle', 0, 5);
    expect(currentGroup(made)).not.toHaveProperty('youtube_quality');
    // A class change on YouTube makes or moves no time, so the game stays local.
    const onYoutube = openSession(made.file, 'f.json', ID, schema, youtube);
    const changed = pressClass(startChange(onYoutube, 2), 'chopping', 2);
    expect(currentGroup(changed).mode).toBe('local');
    expect(currentGroup(changed)).not.toHaveProperty('youtube_quality');
    expect(currentGroup(cutHere(onYoutube, 2)).youtube_quality).toBe('hd1080');
  });

  it('counts a worse stream shown while finding the frame, even if a better one shows at the key press', () => {
    let s = setQuality(setQuality(fresh(youtube), 'small'), 'hd1080');
    s = span(s, 'idle', 0, 5);
    expect(currentGroup(s).youtube_quality).toBe('small');
    // What was seen before an edit does not carry into the next one.
    const again = openSession(newFile(ID, 'x', 100, schema.groupFields), 'f.json', ID, schema, s.by);
    expect(currentGroup(span(again, 'idle', 0, 5)).youtube_quality).toBe('hd1080');
  });

  it('is not lowered by an edit that makes or moves no time', () => {
    const s = span(fresh(youtube), 'idle', 0, 5);
    const changed = pressClass(startChange(setQuality(s, 'small'), 2), 'chopping', 2);
    expect(currentGroup(changed).youtube_quality).toBe('hd1080');
  });

  it('must be a quality name in a loaded file', () => {
    const file = span(fresh(youtube), 'idle', 0, 5).file;
    const bad = { ...file, games: file.games.map((g) => ({ ...g, youtube_quality: 7 })) };
    expect(() => openSession(bad, 'f.json', ID, schema, youtube)).toThrow(/f\.json: .*youtube_quality/);
  });

  it('is taken back with the edit when it is undone', () => {
    const s = span(fresh(youtube), 'idle', 0, 5);
    const lower = span(setQuality(s, 'small'), 'chopping', 5, 9);
    expect(currentGroup(undo(lower)).youtube_quality).toBe('hd1080');
  });
});

describe('the frame rate a project supplies', () => {
  it('reads a rate from a link, taking 59.94 and the like as the exact common rate', () => {
    expect(readRate('60')).toBe(60);
    expect(readRate('59.94')).toBe(60000 / 1001);
    expect(readRate('29.97')).toBe(30000 / 1001);
    expect(readRate('23.976')).toBe(24000 / 1001);
    expect(readRate('60.00')).toBe(60);
    for (const bad of ['', 'sixty', '0', '-30', '1e3', '60fps', '500', 'NaN', '6', '61', '59.9', '48']) expect(readRate(bad)).toBeNull();
  });

  it('on YouTube uses the project rate, else a default nobody confirmed', () => {
    expect(chooseRate('youtube', null, 30)).toEqual({ fps: 30, fpsFrom: 'project' });
    expect(chooseRate('youtube', null, null)).toEqual({ fps: 60, fpsFrom: 'unset' });
  });

  it('on a local file trusts the measured rate, and refuses a copy the project rate disagrees with', () => {
    expect(chooseRate('local', 60, 60)).toEqual({ fps: 60, fpsFrom: 'video' });
    expect(chooseRate('local', 60000 / 1001, readRate('59.94'))).toEqual({ fps: 60000 / 1001, fpsFrom: 'video' });
    expect(chooseRate('local', null, 30)).toEqual({ fps: 30, fpsFrom: 'project' });
    expect(chooseRate('local', null, null)).toEqual({ fps: 60, fpsFrom: 'unset' });
    expect(() => chooseRate('local', 30, 60)).toThrow(/30 frames per second, and the project's link says 60/);
  });

  it('cannot be changed by hand, lets a local file be labelled, and is not written on YouTube', () => {
    const yt = fresh({ ...youtube, fps: 30, fpsFrom: 'project' });
    expect(setFrameRate(yt, 60).by.fps).toBe(30);
    expect(span(yt, 'idle', 0, 5).file).not.toHaveProperty('fps');
    expect(span(fresh({ ...local, fps: 30, fpsFrom: 'project' }), 'idle', 0, 5).file.fps).toBe(30);
  });

  it('refuses a label file that states another rate than the project', () => {
    const file = span(fresh(local), 'idle', 0, 5).file; // fps 60
    expect(() => openSession(file, 'f.json', ID, schema, { ...youtube, fps: 30, fpsFrom: 'project' })).toThrow(/f\.json: .*project's link says 30/);
    expect(() => openSession(file, 'f.json', ID, schema, { ...youtube, fps: 60, fpsFrom: 'project' })).not.toThrow();
  });
});

describe('a stream that shows every second frame', () => {
  it('stands on the frame whose picture is on screen', () => {
    expect([0, 1, 2, 3, 7].map((f) => snapFrame(f, 2))).toEqual([0, 0, 2, 2, 6]);
    expect(snapFrame(7, 1)).toBe(7);
  });
});

describe('while the player shows another video', () => {
  it('accepts no change of any kind, and drops what was pending', () => {
    const before = span(fresh(youtube), 'idle', 0, 5);
    const s = stop(pressClass(before, 'chopping', 6), 'YouTube moved to another video.');
    expect(s.pending).toBeNull();
    const tries = [pressClass(s, 'stirring', 7), mark(s, 7), startChange(s, 2), cutHere(s, 2), undo(s)];
    for (const t of tries) {
      expect(t.file).toBe(before.file);
      expect(t.pending).toBeNull();
      expect(t.message).toMatch(/Nothing was changed/);
    }
  });

  it('accepts changes again once the right video is back, and says what was dropped', () => {
    const open = resume(stop(pressClass(fresh(youtube), 'chopping', 6), 'moved'), 'Back.');
    expect(open.message).toBe('Back. The open chopping label from 6.000s was dropped: start it again.');
    expect(resume(stop(mark(fresh(youtube), 6), 'moved'), 'Back.').message).toMatch(/mark at 6\.000s was dropped/);
    const s = resume(stop(fresh(youtube), 'moved'), 'Back.');
    expect(s.message).toBe('Back.');
    expect(s.stopped).toBeNull();
    expect(currentGroup(span(s, 'idle', 0, 5)).labels).toHaveLength(1);
  });
});
