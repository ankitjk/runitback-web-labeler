import { describe, expect, it } from 'vitest';
import { loadFile } from './file';
import type { GroupField } from './schema';
import {
  cancel, close, currentGroup, cutHere, follow, groupAt, mark, moveEdgeHere, newFile, pressClass, removeTarget,
  secondsByClass, select, setGroupField, startChange, startNextGroup, startSession, undo, type Recorder, type Session,
} from './session';

const course: GroupField = { id: 'course', name: 'Course', key: 'T', default: 'unknown', values: [{ id: 'unknown', name: 'Unknown' }, { id: 'main', name: 'Main' }] };
const by: Recorder = { handle: 'tester', mode: 'local', duration: 100, fps: 60, fpsFrom: 'video', quality: null, qualitySeen: null, resolution: [1920, 1080] };
const fresh = (): Session => startSession(newFile('abcDEF12345', 'https://www.youtube.com/watch?v=abcDEF12345', 100, [course]), by);
const labels = (s: Session) => currentGroup(s).labels.map((x) => [x.start_sec, x.end_sec, x.class]);

describe('a new file', () => {
  it('is one group covering the video, with each group field at its default', () => {
    const s = fresh();
    expect(s.file).toEqual({
      video_id: 'abcDEF12345', video_path: 'https://www.youtube.com/watch?v=abcDEF12345', format: 1, duration_sec: 100,
      games: [{ game_number: 1, start_sec: 0, end_sec: 100, labels: [], course: 'unknown' }],
    });
    expect(loadFile(s.file)).toEqual(s.file);
  });
});

describe('continuous labelling', () => {
  it('closes the open label where the next class key is pressed', () => {
    let s = pressClass(fresh(), 'a', 1);
    expect(s.pending).toEqual({ kind: 'open', start: 1, cls: 'a' });
    expect(labels(s)).toEqual([]);
    s = pressClass(s, 'b', 2.5);
    expect(labels(s)).toEqual([[1, 2.5, 'a']]);
    expect(s.pending).toEqual({ kind: 'open', start: 2.5, cls: 'b' });
    s = close(s, 4);
    expect(labels(s)).toEqual([[1, 2.5, 'a'], [2.5, 4, 'b']]);
    expect(s.pending).toBeNull();
    expect(currentGroup(s).labels.every((x) => x.source === 'human')).toBe(true);
  });

  it('keeps the open label when its own class key is pressed again', () => {
    const s = pressClass(pressClass(fresh(), 'a', 1), 'a', 3);
    expect(s.pending).toEqual({ kind: 'open', start: 1, cls: 'a' });
    expect(s.message).toMatch(/Still labelling/);
  });

  it('refuses other edits while a label is open', () => {
    let s = close(pressClass(fresh(), 'a', 1), 3);
    s = pressClass(s, 'b', 5);
    for (const next of [startChange(s, 2), cutHere(s, 2), moveEdgeHere(s, 'end', 2), removeTarget(s, 2)]) {
      expect(next.message).toMatch(/label is open/);
      expect(next.file).toBe(s.file);
    }
  });
});

describe('mark, then a class key', () => {
  it('labels from the mark to the playhead, in either direction, replacing what was there', () => {
    let s = close(pressClass(fresh(), 'a', 0), 10);
    s = pressClass(mark(s, 6), 'b', 4);
    expect(labels(s)).toEqual([[0, 4, 'a'], [4, 6, 'b'], [6, 10, 'a']]);
    expect(s.pending).toBeNull();
    expect(s.selected).toBe(1);
  });

  it('uses the mark up even when the edit is refused', () => {
    const s = pressClass(mark(fresh(), 5), 'a', 5);
    expect(s.pending).toBeNull();
    expect(s.message).toMatch(/Nothing to label/);
    expect(s.undo).toHaveLength(0);
  });
});

describe('editing a segment', () => {
  const three = () => pressClass(mark(close(pressClass(fresh(), 'a', 0), 10), 4), 'b', 6);

  it('changes the class of the segment under the playhead', () => {
    const s = pressClass(startChange(three(), 5), 'c', 99);
    expect(labels(s)).toEqual([[0, 4, 'a'], [4, 6, 'c'], [6, 10, 'a']]);
  });

  it('acts on the selected segment before the one under the playhead', () => {
    const s = removeTarget(select(three(), 0), 5);
    expect(labels(s)).toEqual([[4, 6, 'b'], [6, 10, 'a']]);
  });

  it('cuts at the playhead and moves an edge with its neighbour', () => {
    let s = cutHere(cancel(three()), 2);
    expect(labels(s)).toEqual([[0, 2, 'a'], [2, 4, 'a'], [4, 6, 'b'], [6, 10, 'a']]);
    s = moveEdgeHere(select(s, 2), 'end', 7);
    expect(labels(s)).toEqual([[0, 2, 'a'], [2, 4, 'a'], [4, 7, 'b'], [7, 10, 'a']]);
  });

  it('drops a pending class change when another edit or selection comes first', () => {
    const changing = startChange(three(), 5); // aimed at the middle segment
    const afterDelete = pressClass(removeTarget(changing, 5), 'c', 8);
    expect(labels(afterDelete)).toEqual([[0, 4, 'a'], [6, 10, 'a']]); // the class key started a new label instead of changing the last segment
    expect(afterDelete.pending).toEqual({ kind: 'open', start: 8, cls: 'c' });
    expect(select(changing, 0).pending).toBeNull();
    expect(cutHere(changing, 5).pending).toBeNull();
  });

  it('says so when there is nothing to act on', () => {
    expect(startChange(fresh(), 5).message).toMatch(/none under the playhead/);
    expect(cutHere(fresh(), 5).message).toMatch(/No segment under the playhead/);
  });

  it('undoes changes one at a time, back to the start', () => {
    let s = three();
    expect(s.undo).toHaveLength(2);
    s = undo(s);
    expect(labels(s)).toEqual([[0, 10, 'a']]);
    s = undo(undo(s));
    expect(labels(s)).toEqual([]);
    expect(s.message).toBe('Nothing to undo');
  });

  it('Esc drops whatever is pending and the selection', () => {
    const s = cancel(select(pressClass(fresh(), 'a', 1), null));
    expect(s.pending).toBeNull();
    expect(s.message).toMatch(/Cancelled the open a label/);
  });
});

describe('groups', () => {
  it('starts the next group at the playhead, closing the open label first', () => {
    let s = pressClass(fresh(), 'a', 0);
    s = startNextGroup(s, 40, 100, [course], 'recipe');
    expect(s.file.games.map((g) => [g.game_number, g.start_sec, g.end_sec, g.labels.length, g.course])).toEqual([[1, 0, 40, 1, 'unknown'], [2, 40, 100, 0, 'unknown']]);
    expect(s.game).toBe(1);
    expect(undo(s).file.games).toHaveLength(1);
  });

  it('refuses a new group that would be empty, cut a label, or not follow the last one', () => {
    const labelled = close(pressClass(fresh(), 'a', 10), 30);
    expect(startNextGroup(labelled, 0, 100, [], 'recipe').message).toMatch(/would be empty/);
    expect(startNextGroup(labelled, 20, 100, [], 'recipe').message).toMatch(/runs past here/);
    const two = startNextGroup(labelled, 40, 100, [], 'recipe');
    expect(startNextGroup({ ...two, game: 0 }, 35, 100, [], 'recipe').message).toMatch(/only start after the last one/);
  });

  it('follows the playhead between groups and sets a group field on the current one', () => {
    let s = startNextGroup(fresh(), 40, 100, [course], 'recipe');
    expect(groupAt(s.file, 39.9)).toBe(0);
    expect(groupAt(s.file, 40)).toBe(1);
    expect(groupAt(s.file, 100)).toBe(1);
    s = follow(s, 10, 'recipe');
    expect(s.game).toBe(0);
    s = setGroupField(s, course, 'main');
    expect(s.file.games.map((g) => g.course)).toEqual(['main', 'unknown']);
    expect(setGroupField(s, course, 'soup').message).toMatch(/not a value/);
  });
});

describe('moving into another group with something pending', () => {
  const two = () => startNextGroup(close(pressClass(fresh(), 'a', 0), 30), 40, 100, [], 'recipe'); // groups 0-40 and 40-100

  it('closes an open label at the end of the group it was started in', () => {
    const s = follow(pressClass(follow(two(), 35, 'recipe'), 'b', 35), 41, 'recipe');
    expect(s.file.games[0]?.labels.map((x) => [x.start_sec, x.end_sec, x.class])).toEqual([[0, 30, 'a'], [35, 40, 'b']]);
    expect(s.file.games[1]?.labels).toEqual([]);
    expect(s.pending).toBeNull();
    expect(s.game).toBe(1);
    expect(s.message).toMatch(/closed at the end of recipe 1/);
  });

  it('drops an open label when moving back, and drops a mark', () => {
    const back = follow(pressClass(two(), 'b', 50), 10, 'recipe');
    expect(back.pending).toBeNull();
    expect(back.file.games.map((g) => g.labels.length)).toEqual([1, 0]);
    expect(back.message).toMatch(/open b label was dropped/);
    expect(follow(mark(two(), 50), 10, 'recipe').pending).toBeNull();
  });
});

describe('seconds per class', () => {
  it('adds up labelled time, not segment counts', () => {
    const s = pressClass(mark(close(pressClass(fresh(), 'a', 0), 10), 4), 'b', 6);
    expect([...secondsByClass(currentGroup(s))]).toEqual([['a', 8], ['b', 2]]);
  });
});
