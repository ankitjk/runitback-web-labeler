// Runs the shared label-format cases copied from RunItBack (test/label_format/).
// Every edit case and every round-trip case must pass: this is what makes this
// tool's label files interchangeable with the other tools'. Every import case
// must pass too: they are RunItBack's checks before it imports a file, and the
// page runs the same checks to warn before a file is sent.
//
// The copy is never edited here. The first test fails if it no longer matches
// the checksums recorded when it was copied (scripts/sync-label-format.mjs).

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadFile, saveFile } from '../src/core/file';
import { checkForImport, goldGamesCounted, type FieldRule, type Role, type VideoFacts } from '../src/core/importCheck';
import { loadSchema } from '../src/core/schema';
import { applyEdit, EditError, overlaps, type Edit, type Segment } from '../src/core/segments';

const COPY = path.join(import.meta.dirname, 'label_format');
const TIME_TOLERANCE = 1e-6;

function filesUnder(dir: string, base = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? filesUnder(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

function cases<T>(folder: string): [string, T][] {
  const dir = path.join(COPY, 'cases', folder);
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => [f.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as T]);
}

/** Structural equality: key order ignored, numbers equal within TIME_TOLERANCE. */
function same(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= TIME_TOLERANCE;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    return ka.length === kb.length && ka.every((k, i) => k === kb[i])
      && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return a === b;
}

const show = (v: unknown) => JSON.stringify(v, null, 1);

interface EditCase { rule: string; before: Segment[]; edit: Edit; after?: Segment[]; refused?: boolean }
interface RoundTripCase { rule: string; file: unknown; saved?: unknown }
interface ImportCase { rule: string; import_as: Role; file_name: string; video: VideoFacts; benchmark_video_ids?: string[]; group_fields?: FieldRule[]; file: unknown; refused: string[]; gold_games_counted?: number[] }

describe('the copy of the shared cases', () => {
  const source = JSON.parse(fs.readFileSync(path.join(COPY, 'SOURCE.json'), 'utf8')) as { commit: string; files: Record<string, string> };

  it('matches the checksums recorded when it was copied from RunItBack', () => {
    const present = filesUnder(COPY).filter((f) => f !== 'SOURCE.json').sort();
    expect(present).toEqual(Object.keys(source.files).sort());
    for (const rel of present) {
      const sum = createHash('sha256').update(fs.readFileSync(path.join(COPY, rel))).digest('hex');
      expect(sum, `${rel} was changed after it was copied; never edit the copy`).toBe(source.files[rel]);
    }
  });

  it('has a rule sentence in every case', () => {
    for (const rel of filesUnder(path.join(COPY, 'cases'))) {
      const c = JSON.parse(fs.readFileSync(path.join(COPY, 'cases', rel), 'utf8')) as { rule?: string };
      expect(c.rule, rel).toBeTruthy();
    }
  });

  it('has edit and round-trip cases to run', () => {
    expect(cases('edits').length).toBeGreaterThan(0);
    expect(cases('roundtrip').length).toBeGreaterThan(0);
  });

  it('has import cases to run, and RunItBack\'s schema to check them against', () => {
    expect(cases('import').length).toBeGreaterThan(0);
    expect(runitbackClasses().length).toBeGreaterThan(0);
  });
});

describe('edit cases', () => {
  it.each(cases<EditCase>('edits'))('%s', (_name, c) => {
    // Load the segments the way a file's segments are loaded.
    const before = loadFile({ video_id: 'x', games: [{ game_number: 1, start_sec: 0, end_sec: 0, labels: c.before }] }).games[0]!.labels;
    const untouched = structuredClone(before);
    expect(['label', 'set_class', 'cut', 'move_edge', 'delete'], 'an edit this runner does not know').toContain(c.edit.op);
    if (c.refused) {
      expect(() => applyEdit(before, c.edit), c.rule).toThrow(EditError);
    } else {
      const after = applyEdit(before, c.edit);
      expect(same(after, c.after), `${c.rule}\n got:      ${show(after)}\n expected: ${show(c.after)}`).toBe(true);
      expect(overlaps(after), 'an edit must not leave an overlap').toEqual([]);
    }
    expect(before, 'an edit must not change the list it was given').toEqual(untouched);
  });
});

describe('round-trip cases', () => {
  it.each(cases<RoundTripCase>('roundtrip'))('%s', (_name, c) => {
    const input = structuredClone(c.file);
    const saved = JSON.parse(JSON.stringify(saveFile(loadFile(input))));
    const expected = c.saved ?? c.file;
    expect(same(saved, expected), `${c.rule}\n got:      ${show(saved)}\n expected: ${show(expected)}`).toBe(true);
    expect(input, 'loading must not change the data it was given').toEqual(c.file);
  });
});

// The import cases are written against RunItBack's own classes, so this is the
// one place a test reads RunItBack's schema (the copy, never the network).
function runitbackClasses(): string[] {
  const file = path.join(COPY, 'schemas', 'runitback.json');
  return loadSchema(JSON.parse(fs.readFileSync(file, 'utf8')), 'runitback.json').classes.map((c) => c.id);
}

describe('import cases', () => {
  const classes = runitbackClasses();
  it.each(cases<ImportCase>('import'))('%s', (_name, c) => {
    const input = structuredClone(c.file);
    const problems = checkForImport(input, c.file_name, c.import_as, c.video, classes, c.benchmark_video_ids ?? [], c.group_fields ?? []);
    const codes = [...new Set(problems.map((p) => p.code))].sort();
    expect(codes, `${c.rule}\n got: ${show(problems)}`).toEqual([...new Set(c.refused)].sort());
    for (const p of problems) expect(p.message, p.code).toBeTruthy();
    if (c.gold_games_counted) expect(goldGamesCounted(input), c.rule).toEqual(c.gold_games_counted);
    expect(input, 'checking must not change the data it was given').toEqual(c.file);
  });
});

// The page has no copy of RunItBack's video, so it passes none.
describe('import checks without RunItBack\'s copy of the video', () => {
  const classes = runitbackClasses();
  const versus = ['fps_mismatch', 'resolution_mismatch', 'duration_mismatch'];
  it.each(cases<ImportCase>('import'))('%s: only the comparisons with the video are left out', (_name, c) => {
    const codes = [...new Set(checkForImport(c.file, c.file_name, c.import_as, null, classes, c.benchmark_video_ids ?? [], c.group_fields ?? []).map((p) => p.code))].sort();
    expect(codes).toEqual([...new Set(c.refused)].filter((code) => !versus.includes(code)).sort());
  });
  it('covers each of the three comparisons', () => {
    const seen = new Set(cases<ImportCase>('import').flatMap(([, c]) => c.refused));
    for (const code of versus) expect(seen.has(code), code).toBe(true);
  });
});
