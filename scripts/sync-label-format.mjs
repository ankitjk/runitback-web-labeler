#!/usr/bin/env node
// Copies the shared label-format cases from RunItBack into test/label_format/.
//
//   node scripts/sync-label-format.mjs            copy from ~/Projects/RunItBack at its main branch
//   node scripts/sync-label-format.mjs --check    check the copy against its recorded checksums
//   options: --from <path to RunItBack>  --ref <branch or commit>
//
// RunItBack owns these files. Never edit the copy: if a case looks wrong, ask
// the RunItBack session to change it there, then run this again.
//
// The copy is taken from what is committed in RunItBack (not from files being
// edited there), and SOURCE.json records the commit and a checksum of every
// file. The tests fail when the copy no longer matches SOURCE.json.
// The schema file is copied too, because the import cases are checked against
// its classes. Only the tests read that copy: the page loads the schema by URL.
// The schema's example images are not copied.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COPY = path.join(ROOT, 'test', 'label_format');
const SOURCE = path.join(COPY, 'SOURCE.json');
const WANTED = ['label_format/README.md', 'label_format/cases', 'label_format/schemas/runitback.json', 'label_format/schemas/runitback/videos.json'];

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const from = option('--from', path.join(os.homedir(), 'Projects', 'RunItBack'));
const ref = option('--ref', 'main');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const git = (...a) => execFileSync('git', ['-C', from, ...a], { maxBuffer: 64 * 1024 * 1024 });

function filesOnDisk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return filesOnDisk(full, base);
    const rel = path.relative(base, full).split(path.sep).join('/');
    return rel === 'SOURCE.json' ? [] : [rel];
  }).sort();
}

function check() {
  if (!fs.existsSync(SOURCE)) {
    console.error('test/label_format/SOURCE.json is missing. Run: node scripts/sync-label-format.mjs');
    return 1;
  }
  const source = JSON.parse(fs.readFileSync(SOURCE, 'utf8'));
  const problems = [];
  const present = filesOnDisk(COPY);
  for (const rel of Object.keys(source.files)) {
    if (!present.includes(rel)) problems.push(`${rel}: missing`);
    else if (sha256(fs.readFileSync(path.join(COPY, rel))) !== source.files[rel]) problems.push(`${rel}: changed since it was copied`);
  }
  for (const rel of present) if (!(rel in source.files)) problems.push(`${rel}: not from RunItBack`);
  if (problems.length) {
    console.error('The copy in test/label_format/ does not match SOURCE.json:');
    for (const p of problems) console.error('  ' + p);
    console.error('Never edit the copy. Run: node scripts/sync-label-format.mjs');
    return 1;
  }
  console.log(`The copy matches SOURCE.json (${present.length} files from RunItBack ${source.commit.slice(0, 7)}).`);
  if (fs.existsSync(path.join(from, '.git'))) {
    const changed = git('diff', '--name-only', source.commit, ref, '--', ...WANTED).toString().trim();
    if (changed) console.log(`Note: RunItBack's ${ref} has newer versions of:\n  ${changed.split('\n').join('\n  ')}`);
  }
  return 0;
}

function sync() {
  if (!fs.existsSync(path.join(from, '.git'))) {
    console.error(`No RunItBack checkout at ${from}. Pass --from <path>.`);
    return 1;
  }
  const commit = git('rev-parse', ref).toString().trim();
  const names = git('ls-tree', '-r', '--name-only', '-z', commit, '--', ...WANTED).toString().split('\0').filter(Boolean);
  if (!names.length) {
    console.error(`No label_format files at ${ref} in ${from}.`);
    return 1;
  }
  fs.rmSync(COPY, { recursive: true, force: true });
  const files = {};
  for (const name of names.sort()) {
    const rel = name.slice('label_format/'.length);
    const bytes = git('show', `${commit}:${name}`);
    fs.mkdirSync(path.dirname(path.join(COPY, rel)), { recursive: true });
    fs.writeFileSync(path.join(COPY, rel), bytes);
    files[rel] = sha256(bytes);
  }
  const source = { from: 'https://github.com/ankitjk/RunItBack', folder: 'label_format', commit, files };
  fs.writeFileSync(SOURCE, JSON.stringify(source, null, 2) + '\n');
  console.log(`Copied ${names.length} files from RunItBack ${commit.slice(0, 7)} into test/label_format/.`);
  return 0;
}

process.exit(args.includes('--check') ? check() : sync());
