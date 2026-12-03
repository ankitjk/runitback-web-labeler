// What the tool records on a file it edits, the checks before a file is
// opened, the handle, and the copy kept in the browser.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clearAll, fileName, fileText, forget, TYPED_HANDLE_KEY, keep, kept, keptAt, keptText, keptVideos, sameFile, type ListedStore } from '../src/core/autosave';
import { loadFile, LoadError, type LabelFile } from '../src/core/file';
import { checkHandle, HandleError } from '../src/core/handle';
import { loadSchema } from '../src/core/schema';
import {
  close, currentGroup, cutHere, follow, moveEdgeHere, newFile, removeTarget, startChange, openSession, pressClass, setFrameRate, setGroupField, startNextGroup, startSession, undo,
  type Recorder, type Session,
} from '../src/core/session';

const schema = loadSchema(JSON.parse(readFileSync(new URL('./fixtures/schema.json', import.meta.url), 'utf8')), 'schema.json');
const ID = 'abcDEF12345';
const URL_ = `https://www.youtube.com/watch?v=${ID}`;
const local: Recorder = { handle: 'ada', mode: 'local', duration: 100, fps: 60, fpsFrom: 'video', quality: null, qualitySeen: null, resolution: [1920, 1080] };
const youtube: Recorder = { handle: 'ada', mode: 'youtube', duration: 100.4, fps: 60, fpsFrom: 'unset', quality: 'hd1080', qualitySeen: 'hd1080', resolution: null };
const fresh = (by: Recorder): Session => startSession(newFile(ID, URL_, by.duration, schema.groupFields), by);
const span = (s: Session, cls: string, from: number, to: number) => close(pressClass(s, cls, from), to);

/** A file as another tool would have written it: two groups, fields this tool does not know. */
const loaded = (extra: Record<string, unknown> = {}): LabelFile =>
  loadFile({
    video_id: ID, video_path: '.video_cache/abcDEF12345.mp4', format: 1, fps: 60, duration_sec: 100, resolution: [1920, 1080], ...extra,
    games: [
      { game_number: 1, start_sec: 0, end_sec: 50, course: 'main', status: 'draft', labels: [{ start_sec: 0, end_sec: 20, class: 'idle', needs_review: true }] },
      { game_number: 2, start_sec: 50, end_sec: 100, labels: [{ start_sec: 50, end_sec: 60, class: 'chopping', source: 'human' }] },
    ],
  });
const open = (file: LabelFile, by: Recorder) => openSession(file, 'abcDEF12345.json', ID, schema, by);

describe('what is recorded on a game', () => {
  it('writes the mode and the handle on a game when it is edited, and not before', () => {
    let s = fresh(local);
    expect(currentGroup(s)).not.toHaveProperty('mode');
    expect(currentGroup(s)).not.toHaveProperty('labelled_by');
    s = span(s, 'idle', 0, 5);
    expect(currentGroup(s).mode).toBe('local');
    expect(currentGroup(s).labelled_by).toEqual(['ada']);
  });

  it('records youtube as the mode of a game edited on the YouTube player', () => {
    expect(currentGroup(span(fresh(youtube), 'idle', 0, 5)).mode).toBe('youtube');
  });

  it('touches only the game that was edited', () => {
    const s = span(open(loaded(), local), 'stirring', 20, 30);
    expect(s.file.games[0]?.labelled_by).toEqual(['ada']);
    expect(s.file.games[1]).not.toHaveProperty('labelled_by');
    expect(s.file.games[1]).not.toHaveProperty('mode');
  });

  it('adds a handle once, after those already there, in order of first edit', () => {
    const file = loaded();
    file.games[0]!.labelled_by = ['grace'];
    let s = span(open(file, local), 'stirring', 20, 30);
    s = span(s, 'plating', 30, 40);
    expect(s.file.games[0]?.labelled_by).toEqual(['grace', 'ada']);
    const again = span(open(s.file, { ...local, handle: 'grace' }), 'idle', 40, 45);
    expect(again.file.games[0]?.labelled_by).toEqual(['grace', 'ada']);
  });

  it('keeps a game as youtube when it is later edited on a local file', () => {
    const file = loaded();
    file.games[0]!.mode = 'youtube';
    expect(span(open(file, local), 'stirring', 20, 30).file.games[0]?.mode).toBe('youtube');
  });

  it('turns a local game into youtube when a time is made or moved on the YouTube player', () => {
    const file = loaded();
    file.games[0]!.mode = 'local';
    expect(span(open(file, youtube), 'stirring', 20, 30).file.games[0]?.mode).toBe('youtube');
    expect(cutHere(open(file, youtube), 10).file.games[0]?.mode).toBe('youtube');
    expect(moveEdgeHere(open(file, youtube), 'end', 15).file.games[0]?.mode).toBe('youtube');
  });

  it('leaves a local game local when an edit on YouTube makes or moves no time, and still records the handle', () => {
    const file = loaded();
    file.games[0]!.mode = 'local';
    const field = schema.groupFields[0]!;
    const edits = [
      pressClass(startChange(open(file, youtube), 5), 'stirring', 5),
      removeTarget(open(file, youtube), 5),
      setGroupField(open(file, youtube), field, 'unknown'),
    ];
    for (const s of edits) {
      expect(s.changes).toBe(1);
      expect(s.file.games[0]?.mode).toBe('local');
      expect(s.file.games[0]?.labelled_by).toEqual(['ada']);
    }
  });

  it('records nothing when a group field is set to the value it has', () => {
    const before = open(loaded(), local);
    const field = schema.groupFields[0]!;
    const s = setGroupField(before, field, 'main');
    expect(s.file).toBe(before.file);
    expect(s.changes).toBe(0);
    expect(setGroupField(follow(before, 60, 'recipe'), field, field.default).changes).toBe(0); // absent means the default
  });

  it('refuses every change on a local file until the frame rate is measured or chosen', () => {
    const unset = fresh({ ...local, fpsFrom: 'unset' });
    const refusedEdit = span(unset, 'idle', 0, 5);
    expect(refusedEdit.file).toBe(unset.file);
    expect(refusedEdit.message).toMatch(/frame rate/);
    const chosen = span(setFrameRate(unset, 30), 'idle', 0, 5);
    expect(chosen.file.fps).toBe(30);
    expect(currentGroup(chosen).labels).toHaveLength(1);
  });

  it('records the handle on both games when a new one is started, and on a game whose field is set', () => {
    let s = startNextGroup(span(fresh(local), 'idle', 0, 5), 40, 100, schema.groupFields, 'recipe');
    expect(s.file.games.map((g) => g.labelled_by)).toEqual([['ada'], ['ada']]);
    const field = schema.groupFields[0]!;
    s = setGroupField(follow(open(loaded(), local), 60, 'recipe'), field, field.values[1]!.id);
    expect(s.file.games.map((g) => g.labelled_by)).toEqual([undefined, ['ada']]);
  });

  it('takes the record back when the edit is undone', () => {
    const before = open(loaded(), local);
    const s = undo(span(before, 'stirring', 20, 30));
    expect(s.file).toEqual(before.file);
  });

  it('does not record a refused edit', () => {
    const s = span(open(loaded(), local), 'idle', 5, 10); // already idle there
    expect(s.file.games[0]).not.toHaveProperty('labelled_by');
  });

  it('keeps fields it does not know, at every level', () => {
    const s = span(open(loaded({ note: 'kept' }), local), 'stirring', 20, 30);
    expect(s.file.note).toBe('kept');
    expect(s.file.games[0]?.status).toBe('draft');
    expect(s.file.games[0]?.labels[0]?.needs_review).toBe(true);
    expect(s.file.video_path).toBe('.video_cache/abcDEF12345.mp4'); // a loaded file keeps its value
  });
});

describe('what is recorded about the video', () => {
  it('a new file holds the watch address and the length; a local edit adds the frame rate and size', () => {
    let s = fresh(local);
    expect(s.file.video_path).toBe(URL_);
    expect(s.file.duration_sec).toBe(100);
    expect(s.file).not.toHaveProperty('fps');
    s = span(s, 'idle', 0, 5);
    expect(s.file.fps).toBe(60);
    expect(s.file.resolution).toEqual([1920, 1080]);
  });

  it('a file edited only on YouTube has the length but no frame rate or size', () => {
    const s = span(fresh(youtube), 'idle', 0, 5);
    expect(s.file.duration_sec).toBe(100.4);
    expect(s.file).not.toHaveProperty('fps');
    expect(s.file).not.toHaveProperty('resolution');
  });

  it('a YouTube-only file gains the frame rate and size when it is edited on a local file', () => {
    const first = span(fresh(youtube), 'idle', 0, 5).file;
    const s = span(open(first, local), 'chopping', 5, 9);
    expect(s.file.fps).toBe(60);
    expect(s.file.resolution).toEqual([1920, 1080]);
    expect(s.file.duration_sec).toBe(100.4); // not replaced
  });

  it('never replaces what a loaded file says about the video', () => {
    const s = span(open(loaded({ fps: 59.94 }), { ...local, fpsFrom: 'unset' }), 'stirring', 20, 30);
    expect(s.file.fps).toBe(59.94);
    expect(s.by.fps).toBe(59.94); // and its times are on the file's grid
  });

  it('lets the frame rate change only before the first change, and never on a file that states one', () => {
    let s = setFrameRate(fresh(youtube), 30);
    expect(s.by.fps).toBe(30);
    s = setFrameRate(span(s, 'idle', 0, 5), 60);
    expect(s.by.fps).toBe(30);
    expect(setFrameRate(open(loaded(), local), 30).by.fps).toBe(60);
  });
});

describe('opening a file', () => {
  const refused = (file: LabelFile, by: Recorder, why: RegExp) => {
    expect(() => open(file, by)).toThrow(LoadError);
    expect(() => open(file, by)).toThrow(why);
    expect(() => open(file, by)).toThrow(/^abcDEF12345\.json: /);
  };

  it('opens a file that agrees with the video, schema and mode', () => {
    expect(open(loaded(), local).file).toEqual(loaded());
    expect(open(loaded(), youtube).file).toEqual(loaded());
  });

  it('refuses a gold file on the YouTube player, and opens it on a local file', () => {
    refused(loaded({ role: 'gold' }), youtube, /gold/);
    expect(open(loaded({ role: 'gold' }), local).file.role).toBe('gold');
  });

  it('refuses a gold file that has a game labelled on YouTube, in either mode', () => {
    const file = loaded({ role: 'gold' });
    file.games[1]!.mode = 'youtube';
    refused(file, local, /recipe 2 was labelled on the YouTube player/);
  });

  it('refuses labels for another video', () => {
    expect(() => openSession(loaded(), 'abcDEF12345.json', 'zzzzzzzzzzz', schema, local)).toThrow(/not zzzzzzzzzzz/);
  });

  it('refuses a class or a group value the schema does not have', () => {
    const a = loaded();
    a.games[1]!.labels[0]!.class = 'juggling';
    refused(a, local, /"juggling" is not in the schema "Kitchen"/);
    const b = loaded();
    b.games[0]!.course = 'breakfast';
    refused(b, local, /"breakfast" is not a value of Course/);
  });

  it('refuses a mode or a list of handles that breaks the format', () => {
    const a = loaded();
    a.games[0]!.mode = 'tv';
    refused(a, local, /`mode` is "tv"/);
    const b = loaded();
    b.games[0]!.labelled_by = 'ada';
    refused(b, local, /`labelled_by` must be a list/);
    const c = loaded();
    c.games[1]!.labelled_by = ['grace', 'someone@example.com'];
    refused(c, local, /email address/);
  });

  it('refuses a different copy of the video: frame rate, size or length', () => {
    refused(loaded(), { ...local, fps: 30 }, /60 frames per second/);
    refused(loaded(), { ...local, resolution: [1280, 720] }, /1920x1080 copy/);
    refused(loaded(), { ...local, duration: 90 }, /100s long/);
    refused(loaded(), { ...youtube, duration: 90 }, /100s long/);
  });

  it('accepts a length within a second, and a frame rate the person set by hand', () => {
    expect(() => open(loaded(), { ...local, duration: 100.6 })).not.toThrow();
    expect(() => open(loaded(), { ...local, fps: 30, fpsFrom: 'person' })).not.toThrow();
    expect(() => open(loaded(), { ...youtube, fps: 30 })).not.toThrow();
  });
});

describe('the handle', () => {
  it('accepts a made-up name and trims it', () => {
    expect(checkHandle('  ada_99 ')).toBe('ada_99');
    expect(checkHandle('José.M-2')).toBe('José.M-2');
  });
  it('refuses an email address, an empty handle, spaces and a very long one', () => {
    for (const bad of ['ada@example.com', '@ada', '', '   ', 'ada lovelace', 'a'.repeat(41), 'ada<b>']) expect(() => checkHandle(bad)).toThrow(HandleError);
  });
});

describe('the copy kept in the browser', () => {
  const memory = (): ListedStore & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return {
      data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k),
      get length() { return data.size; }, key: (i) => [...data.keys()][i] ?? null,
    };
  };

  it('clears every kept copy and the handle, and nothing another site keeps', () => {
    const store = memory();
    keep(store, loaded(), '2026-12-01T10:00:00.000Z', false);
    store.setItem('runitback-web-labeler:labels:zzzzzzzzzzz', 'damaged'); // a copy that cannot be read is cleared too
    store.setItem(TYPED_HANDLE_KEY, 'ada');
    store.setItem('another-site:labels:abcDEF12345', 'theirs');
    store.setItem('web-labeler:handle', 'old name, not ours any more');
    expect(keptVideos(store)).toEqual([ID, 'zzzzzzzzzzz']);
    expect(clearAll(store)).toBe(3);
    expect([...store.data.keys()].sort()).toEqual(['another-site:labels:abcDEF12345', 'web-labeler:handle']);
    expect(keptVideos(store)).toEqual([]);
    expect(kept(store, ID)).toBeNull();
    expect(clearAll(store)).toBe(0);
  });

  it('gives back the same file, unknown fields and unrounded numbers included', () => {
    const store = memory();
    const file = loaded({ note: 'kept' });
    file.games[0]!.labels[0]!.end_sec = 20.116666666666667;
    keep(store, file, '2026-12-01T10:00:00.000Z', false);
    expect(kept(store, ID)).toEqual({ file, keptAt: '2026-12-01T10:00:00.000Z', inAFile: false, fps: null, title: null });
    // The frame rate the link gave is kept beside the labels, not in them, so the copy can be continued without the link.
    keep(store, file, '2026-12-01T10:00:00.000Z', false, { fps: 60000 / 1001, title: '  A set: winners finals  ' });
    expect(kept(store, ID)).toEqual({ file, keptAt: '2026-12-01T10:00:00.000Z', inAFile: false, fps: 60000 / 1001, title: 'A set: winners finals' });
    keep(store, file, '2026-12-01T10:00:00.000Z', false, { title: 'x'.repeat(500) });
    expect(kept(store, ID)?.title).toHaveLength(200);
    keep(store, file, '2026-12-01T10:00:00.000Z', false, { fps: 60000 / 1001, title: '   ' });
    expect(kept(store, ID)?.title).toBeNull();
    expect(keptText(store, ID)!.text).toBe(fileText(file)); // the label file itself is the same with or without it
    // A rate no video has is not trusted.
    const [k] = [...store.data.keys()];
    store.data.set(k!, store.data.get(k!)!.replace(/"fps":[^,]+/, '"fps":17'));
    expect(kept(store, ID)?.fps).toBeNull();
    keep(store, file, '2026-12-01T10:00:00.000Z', false);
    expect(kept(store, 'zzzzzzzzzzz')).toBeNull();
    expect(keptAt(store, ID)).toBe('2026-12-01T10:00:00.000Z');
    expect(keptAt(store, 'zzzzzzzzzzz')).toBeNull();
    expect(sameFile(kept(store, ID)!.file, file)).toBe(true);
    expect(sameFile(loaded(), file)).toBe(false);
    forget(store, ID);
    expect(kept(store, ID)).toBeNull();
  });

  it('refuses a damaged copy instead of dropping it', () => {
    const store = memory();
    keep(store, loaded(), '2026-12-01T10:00:00.000Z', true);
    const [key] = [...store.data.keys()];
    store.data.set(key!, '{"keptAt": "x", "file": {"video_id": "abcDEF12345"}}');
    expect(() => kept(store, ID)).toThrow(LoadError);
    store.data.set(key!, 'not json');
    expect(() => kept(store, ID)).toThrow(/kept in this browser/);
    expect(store.data.size).toBe(1);
  });

  it('hands over the kept copy as a file without checking it, even one that can no longer be opened', () => {
    const store = memory();
    expect(keptText(store, ID)).toBeNull();
    const file = loaded({ note: 'kept' });
    file.games[0]!.labels[0]!.end_sec = 20.116666666666667;
    keep(store, file, '2026-12-01T10:00:00.000Z', false);
    const good = keptText(store, ID)!;
    expect(good.name).toBe('abcDEF12345.json');
    expect(good.text).toBe(fileText(file)); // the same text Save writes, the unrounded number included

    // A copy that loadFile refuses (format 2) still comes out, as it is.
    const [key] = [...store.data.keys()];
    store.data.set(key!, JSON.stringify({ keptAt: 'x', file: { video_id: ID, format: 2, games: 'broken' } }));
    expect(() => kept(store, ID)).toThrow(LoadError);
    expect(JSON.parse(keptText(store, ID)!.text)).toEqual({ video_id: ID, format: 2, games: 'broken' });

    // Text that is not JSON, or has no file in it, comes out untouched.
    for (const raw of ['{"keptAt": "x", "file": {"video_id"', '{"keptAt": "x"}', '[1, 2]']) {
      store.data.set(key!, raw);
      expect(keptText(store, ID)).toEqual({ name: 'abcDEF12345.json', text: raw });
    }
    expect(store.data.size).toBe(1); // reading it changes nothing
  });

  it('writes a file that loads back equal, named after the video', () => {
    const s = span(open(loaded(), local), 'stirring', 20, 30);
    expect(fileName(s.file)).toBe('abcDEF12345.json');
    expect(loadFile(JSON.parse(fileText(s.file)))).toEqual(s.file);
    expect(fileText(s.file).endsWith('}\n')).toBe(true);
  });
});
