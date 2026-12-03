// A label file sent from the page to RunItBack: what the receiving program
// checks before it stores one, and where it stores it. Plain logic, so the
// page, the receiving program and the tests all use the same code.
//
// The receiving program is the gate: the page runs the same checks first only
// to tell the labeller sooner. Nothing here trusts what the page says.

import { loadFile, LoadError } from './file';
import { checkHandle, HandleError } from './handle';
import { checkForImport, type FieldRule, type Problem } from './importCheck';

/** A label file for a whole set is a few hundred kilobytes; anything near this is not one. */
export const MAX_BYTES = 2_000_000;

/** A file was refused. `problems` lists RunItBack's reasons when there are any. */
export class SubmissionError extends Error {
  constructor(message: string, readonly problems: Problem[] = []) {
    super(message);
  }
}

export interface Checked {
  videoId: string;
  games: number;
  labels: number;
  /** The handles written on the games, in order of first appearance. */
  handles: string[];
}

const NAME = /^([A-Za-z0-9_-]{11})\.json$/;
/** The length of the text in bytes, as UTF-8. Counted here because this module uses nothing a browser or Node adds. */
function bytes(text: string): number {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/**
 * Check the text of a file as it was sent. `classes` are the class ids of RunItBack's schema, and
 * `sender` is the handle of the person sending (the code the receiving program made from the Discord account they signed in with).
 * Refused: a name that is not `<video id>.json`, text that is too long or not a label file,
 * a gold file (gold is not made through the page), a file with no label, a handle that could not
 * be one, a file in which no game is recorded as edited by the sender, and anything RunItBack's
 * import would refuse in a training file. `benchmarkVideoIds` are the videos RunItBack is
 * measured on, which its import never takes as training. `groupFields` are the schema's per-group
 * fields: a file with a required one not set, in a game that has labels, is refused.
 */
export function checkSubmission(name: string, text: string, classes: string[], sender: string, benchmarkVideoIds: string[] = [], groupFields: FieldRule[] = []): Checked {
  const named = NAME.exec(name);
  if (!named) throw new SubmissionError(`The file must be named after its video, like abcDEF12345.json, not ${JSON.stringify(name.slice(0, 80))}`);
  if (bytes(text) > MAX_BYTES) throw new SubmissionError(`${name}: it is larger than ${MAX_BYTES / 1_000_000} MB, which no label file is`);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SubmissionError(`${name}: it is not JSON`);
  }
  let file;
  try {
    file = loadFile(data, name);
  } catch (e) {
    if (e instanceof LoadError) throw new SubmissionError(e.message);
    throw e;
  }
  if (file.role === 'gold') throw new SubmissionError(`${name}: it is a gold file. Gold files are not sent through the page`);
  const labels = file.games.reduce((n, g) => n + g.labels.length, 0);
  if (labels === 0) throw new SubmissionError(`${name}: it has no labels in it`);
  const problems = checkForImport(data, name, 'training', null, classes, benchmarkVideoIds, groupFields);
  if (problems.length > 0) throw new SubmissionError(`${name}: RunItBack would refuse it (${problems.length} problem(s))`, problems);
  // The handles end up in the stored file's history, so each must be a handle and nothing else.
  const handles: string[] = [];
  for (const g of file.games) {
    for (const h of Array.isArray(g.labelled_by) ? g.labelled_by : []) {
      try {
        if (typeof h !== 'string' || checkHandle(h) !== h) throw new HandleError('not a handle');
      } catch (e) {
        if (e instanceof HandleError) throw new SubmissionError(`${name}: game ${String(g.game_number)} records ${JSON.stringify(String(h).slice(0, 60))} as a labeller, which is not a handle`);
        throw e;
      }
      if (!handles.includes(h)) handles.push(h);
    }
  }
  // The sender's own handle must be on the labels: it is the one handle in the file that a Discord sign-in stands behind.
  if (!handles.includes(sender)) {
    throw new SubmissionError(`${name}: no game in it carries your code (${sender}), so these labels do not count as yours yet. That is the case for labels made before you signed in, or opened from someone else's file. Change anything in them while signed in, then send again`);
  }
  return { videoId: named[1] ?? '', games: file.games.length, labels, handles };
}

/**
 * Where a received file is stored: one folder per video, then one per time and sender, holding the
 * file under the name the format requires. Nothing is ever replaced: every send is a new path.
 * `senderId` is the sender's Discord id, which is digits only.
 */
export function submissionPath(videoId: string, receivedAt: Date, senderId: string): string {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) throw new SubmissionError(`Not a video id: ${JSON.stringify(videoId)}`);
  if (!/^\d{5,25}$/.test(senderId)) throw new SubmissionError('The sender has no Discord id');
  const stamp = receivedAt.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z'); // 20261203T094500Z
  return `submissions/${videoId}/${stamp}-${senderId}/${videoId}.json`;
}
