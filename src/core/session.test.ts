import { describe, expect, it } from 'vitest';
import { loadFile } from './file';
import type { GroupField } from './schema';
import {
  cancel, close, currentGroup, cutHere, fieldsAtDefault, follow, groupAt, jumpToUnlabelled, mark, moveEdgeHere, newFile, nextUnlabelled, pressClass, removeTarget,
  secondsByClass, select, setGroupField, startChange, startNextGroup, startSession, undo, type Recorder, type Session,
} from './session';

const course: GroupField = { id: 'course', name: 'Course', key: 'T', default: 'unknown', values: [{ id: 'unknown', name: 'Unknown' }, { id: 'main', name: 'Main' }], required: false };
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

  it('says which group fields are still at the default, for the reminder', () => {
    let s = startNextGroup(fresh(), 40, 100, [course], 'recipe');
    s = setGroupField(follow(s, 10, 'recipe'), course, 'main');
    expect(s.file.games.map((g) => fieldsAtDefault(g, [course]).map((f) => f.id))).toEqual([[], ['course']]);
    // A group from a file made before the field existed has no value, which reads as the default.
    const { course: _, ...older } = s.file.games[0]!;
    expect(fieldsAtDefault(older as typeof s.file.games[0], [course])).toEqual([course]);
    // Set back to the default on purpose, it is still listed: the page reminds, it does not refuse.
    expect(fieldsAtDefault(currentGroup(setGroupField(s, course, 'unknown')), [course])).toEqual([course]);
    expect(fieldsAtDefault(s.file.games[1]!, [])).toEqual([]);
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

describe('the next unlabelled part', () => {
  const frame = 0.5 / 60;
  // Labels 0-10 and 20-30 in a 100-second group: 10-20 and 30-100 are unlabelled.
  const some = () => close(pressClass(close(pressClass(fresh(), 'a', 0), 10), 'b', 20), 30);

  it('is the start of the video when nothing is labelled', () => {
    expect(nextUnlabelled(fresh().file, -1, frame)).toEqual({ time: 0, wrapped: false });
  });

  it('is where the labels stop, when they run from the start', () => {
    const s = close(pressClass(fresh(), 'a', 0), 10);
    expect(nextUnlabelled(s.file, -1, frame)).toEqual({ time: 10, wrapped: false });
  });

  it('finds a hole between labels, then the next one after the playhead', () => {
    expect(nextUnlabelled(some().file, -1, frame)).toEqual({ time: 10, wrapped: false });
    expect(nextUnlabelled(some().file, 10, frame)).toEqual({ time: 30, wrapped: false });
    expect(nextUnlabelled(some().file, 15, frame)).toEqual({ time: 30, wrapped: false });
  });

  it('goes back to the first one when none starts after the playhead', () => {
    expect(nextUnlabelled(some().file, 30, frame)).toEqual({ time: 10, wrapped: true });
    expect(nextUnlabelled(some().file, 80, frame)).toEqual({ time: 10, wrapped: true });
  });

  it('looks in every group, in order', () => {
    // Group 1 is 0-50 and fully labelled; group 2 is 50-100 with labels from 50 to 60.
    let s = close(pressClass(fresh(), 'a', 0), 50);
    s = startNextGroup(s, 50, 100, [course], 'round');
    s = close(pressClass(s, 'b', 50), 60);
    expect(s.file.games.map((g) => [g.start_sec, g.end_sec])).toEqual([[0, 50], [50, 100]]);
    expect(nextUnlabelled(s.file, -1, frame)).toEqual({ time: 60, wrapped: false });
  });

  it('is null when every group is labelled from start to end', () => {
    const s = close(pressClass(fresh(), 'a', 0), 100);
    expect(nextUnlabelled(s.file, -1, frame)).toBeNull();
  });

  it('does not count a stretch shorter than the shortest given, and is not fooled by overlapping labels', () => {
    const file = loadFile({
      video_id: 'abcDEF12345', games: [{ game_number: 1, start_sec: 0, end_sec: 100, labels: [
        { start_sec: 0, end_sec: 60, class: 'a' }, { start_sec: 10, end_sec: 20, class: 'b' }, { start_sec: 60.004, end_sec: 100, class: 'a' },
      ] }],
    });
    expect(nextUnlabelled(file, -1, frame)).toBeNull();
    expect(nextUnlabelled(file, -1, 0.001)).toEqual({ time: 60, wrapped: false });
  });
});

describe('jumping to the next unlabelled part', () => {
  const frame = 1 / 60;
  const jump = (s: Session, now: number, near = frame) => jumpToUnlabelled(s, now, near, frame / 2, 'round');
  // Labels 0-10 and 20-30 in a 100-second group: 10-20 and 30-100 are unlabelled.
  const some = () => close(pressClass(close(pressClass(fresh(), 'a', 0), 10), 'b', 20), 30);

  it('gives the time to show and changes no label', () => {
    const s = some();
    const out = jump(s, 0);
    expect(out.time).toBe(10);
    expect(out.session.file).toBe(s.file);
    expect(out.session.changes).toBe(s.changes);
    expect(out.session.message).toBe('At 10.000s, where the next unlabelled part starts.');
  });

  it('moves on from a part the player sits on, or just before', () => {
    expect(jump(some(), 10).time).toBe(30);
    expect(jump(some(), 10 - frame).time).toBe(30); // landed one frame early
    expect(jump(some(), 10 - 2 * frame, 2 * frame).time).toBe(30); // a player that shows every second frame
    expect(jump(some(), 10 - 2 * frame).time).toBe(10); // two frames early is not at it
  });

  it('moves on when the stored times of two neighbouring frames are more than a frame apart', () => {
    // Frame 1849 at 60 a second is stored as 30.8167 and frame 1848 as 30.8: 0.0167 apart, more than 1/60.
    const s = close(pressClass(close(pressClass(fresh(), 'a', 0), 30.8167), 'b', 40), 50);
    expect(jump(s, 30.8).time).toBe(50);
    expect(jump(close(pressClass(fresh(), 'a', 0), 30.8167), 30.8)).toMatchObject({ time: 30.8167, session: { message: 'This is where the only unlabelled part starts, 30.817s.' } });
  });

  it('goes back to the first part, and says when it is the only one', () => {
    expect(jump(some(), 30)).toMatchObject({ time: 10, session: { message: 'No unlabelled part starts after here. Back at the first one, 10.000s.' } });
    const one = close(pressClass(fresh(), 'a', 0), 10);
    expect(jump(one, 10 - frame)).toMatchObject({ time: 10, session: { message: 'This is where the only unlabelled part starts, 10.000s.' } });
  });

  it('goes to the start of the unlabelled part the playhead is inside, then on to the next', () => {
    expect(jump(some(), 15)).toMatchObject({ time: 10, session: { message: 'At 10.000s, where this unlabelled part starts.' } });
    expect(jump(some(), 10).time).toBe(30);
    expect(jump(some(), 50).time).toBe(30); // in the last part: its start, not back to the first part
    expect(jump(some(), 30).time).toBe(10);
  });

  it('reaches the hole a deleted label leaves, though another part starts later', () => {
    // Labels 0-10 and 20-30; the playhead is at 5, inside the first, which is then deleted.
    const s = removeTarget(follow(some(), 5, 'round'), 5);
    expect(labels(s)).toEqual([[20, 30, 'b']]);
    expect(jump(s, 5)).toMatchObject({ time: 0, session: { file: s.file } });
    expect(jump(s, 0).time).toBe(30);
  });

  it('moves on through two parts that touch where a group ends, though the player lands a frame early', () => {
    // Group 1 is 0-50 with a label 0-10; group 2 is 50-100 with a label 60-70. Unlabelled: 10-50, 50-60, 70-100.
    let s = startNextGroup(close(pressClass(fresh(), 'a', 0), 10), 50, 100, [course], 'round');
    s = close(pressClass(s, 'b', 60), 70);
    expect(jump(s, 10).time).toBe(50);
    expect(jump(s, 50).time).toBe(70);
    expect(jump(s, 50 - frame).time).toBe(70);
    expect(jump(s, 70 - frame).time).toBe(10); // none starts later: back to the first
    expect(jump(s, 55).time).toBe(50);
  });

  it('counts the very end of the video as inside the last part', () => {
    expect(jump(some(), 100)).toMatchObject({ time: 30, session: { message: 'At 30.000s, where this unlabelled part starts.' } });
  });

  it('does not jump when nothing is unlabelled', () => {
    const s = close(pressClass(fresh(), 'a', 0), 100);
    expect(jump(s, 5)).toMatchObject({ time: null, session: { file: s.file, message: 'Nothing is unlabelled: every round is labelled from its start to its end.' } });
  });

  it('is refused while a label is open or a mark is set, so the jump cannot close or drop it', () => {
    // Group 1 is 0-50, group 2 is 50-100 and empty; a label is open in group 1.
    let s = startNextGroup(close(pressClass(fresh(), 'a', 0), 10), 50, 100, [course], 'round');
    s = pressClass(follow(s, 20, 'round'), 'b', 20);
    expect(s.pending).toEqual({ kind: 'open', start: 20, cls: 'b' });
    const out = jump(s, 60);
    expect(out.time).toBeNull();
    expect(out.session.file).toBe(s.file);
    expect(out.session.pending).toEqual(s.pending);
    expect(out.session.message).toBe('Close the open b label with E, or drop it with Esc, before jumping.');
    const marked = mark(some(), 12);
    expect(jump(marked, 12)).toMatchObject({ time: null, session: { pending: marked.pending, message: 'Finish what you started, or cancel it with Esc, before jumping.' } });
  });

  it('shows the group the part is in', () => {
    // Group 1 is 0-50 and fully labelled; group 2 is 50-100 with labels from 50 to 60.
    let s = startNextGroup(close(pressClass(fresh(), 'a', 0), 50), 50, 100, [course], 'round');
    s = follow(close(pressClass(s, 'b', 50), 60), 5, 'round');
    expect(s.game).toBe(0);
    const out = jump(s, 5);
    expect(out).toMatchObject({ time: 60, session: { game: 1, file: s.file, message: 'At 60.000s, where the next unlabelled part starts.' } });
  });
});
