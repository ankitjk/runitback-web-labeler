import { describe, expect, it } from 'vitest';
import { loadFile, LoadError, saveFile } from './file';

const segment = { start_sec: 0, end_sec: 1, class: 'a' };
const game = { game_number: 1, start_sec: 0, end_sec: 10, labels: [segment] };
const file = { video_id: 'v', games: [game] };

describe('loading a label file', () => {
  it('accepts a minimal file and saves it unchanged', () => {
    expect(saveFile(loadFile(file))).toEqual(file);
  });

  it('keeps `class` when an old segment also has `scene_class`', () => {
    const loaded = loadFile({ video_id: 'v', games: [{ ...game, labels: [{ ...segment, scene_class: 'b' }] }] });
    expect(loaded.games[0]?.labels[0]).toEqual(segment);
  });

  it('allows overlapping segments and gaps, which the edits fix', () => {
    const labels = [segment, { start_sec: 0.5, end_sec: 2, class: 'b' }, { start_sec: 5, end_sec: 6, class: 'a' }];
    expect(loadFile({ video_id: 'v', games: [{ ...game, labels }] }).games[0]?.labels).toHaveLength(3);
  });

  it.each([
    ['not an object', [1, 2], /top level must be an object/],
    ['a newer format', { ...file, format: 2 }, /format 2.*reads format 1 only/],
    ['an unknown role', { ...file, role: 'test' }, /`role` is "test"/],
    ['no video_id', { games: [] }, /`video_id`/],
    ['games not a list', { video_id: 'v', games: {} }, /`games` must be a list/],
    ['a game that is not an object', { video_id: 'v', games: [3] }, /games\[0\] must be an object/],
    ['a game without a number', { video_id: 'v', games: [{ ...game, game_number: '1' }] }, /`game_number`/],
    ['a game without an end', { video_id: 'v', games: [{ ...game, end_sec: undefined }] }, /game 1\): `end_sec`/],
    ['labels not a list', { video_id: 'v', games: [{ ...game, labels: null }] }, /`labels` must be a list/],
    ['a segment that is not an object', { video_id: 'v', games: [{ ...game, labels: ['x'] }] }, /labels\[0\].*must be an object/],
    ['a segment time that is not a number', { video_id: 'v', games: [{ ...game, labels: [{ ...segment, end_sec: '1' }] }] }, /must be numbers/],
    ['a segment that ends before it starts', { video_id: 'v', games: [{ ...game, labels: [{ ...segment, end_sec: 0 }] }] }, /must be after `start_sec`/],
    ['a segment without a class', { video_id: 'v', games: [{ ...game, labels: [{ start_sec: 0, end_sec: 1 }] }] }, /`class` must be a non-empty string/],
  ])('refuses %s, naming the file and the rule', (_what, data, message) => {
    expect(() => loadFile(data, 'abc.json')).toThrow(LoadError);
    expect(() => loadFile(data, 'abc.json')).toThrow(message);
    expect(() => loadFile(data, 'abc.json')).toThrow(/^abc\.json: /);
  });
});
