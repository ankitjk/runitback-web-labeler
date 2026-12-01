// Draws a strip of the current group's segments: either the whole group, or a
// close-up of a few seconds around the playhead where single frames are wide
// enough to see. Display only; it never changes labels.

import type { Pending } from '../core/session';
import { overlaps, type Segment } from '../core/segments';

export interface StripState {
  labels: Segment[];
  groupStart: number;
  groupEnd: number;
  playhead: number;
  pending: Pending;
  selected: number | null;
  colorOf: (cls: string) => string;
  /** Seconds shown around the playhead, or null for the whole group. */
  windowSecs: number | null;
}

export const UNKNOWN_CLASS = '#888888';
const UNLABELLED = '#1e1e1e';
const OUTSIDE = '#000000';
const OVERLAP = '#ff1744';

export function range(s: StripState): [number, number] {
  if (s.windowSecs === null) return [s.groupStart, s.groupEnd > s.groupStart ? s.groupEnd : s.groupStart + 1];
  return [s.playhead - s.windowSecs / 2, s.playhead + s.windowSecs / 2];
}

export function timeAt(s: StripState, x: number, width: number): number {
  const [lo, hi] = range(s);
  return lo + (x / Math.max(1, width)) * (hi - lo);
}

export function drawStrip(canvas: HTMLCanvasElement, s: StripState): void {
  const ratio = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const c = canvas.getContext('2d');
  if (!c) return;
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  const [lo, hi] = range(s);
  const x = (t: number) => ((t - lo) / (hi - lo)) * w;
  const span = (a: number, b: number, min = 1): [number, number] => [x(a), Math.max(min, x(b) - x(a))];

  c.fillStyle = UNLABELLED;
  c.fillRect(0, 0, w, h);
  c.fillStyle = OUTSIDE;
  for (const [a, b] of [[lo, s.groupStart], [s.groupEnd, hi]] as const) {
    if (b > a) c.fillRect(span(a, b)[0], 0, span(a, b)[1], h);
  }

  const visible = s.labels.filter((seg) => seg.end_sec > lo && seg.start_sec < hi);
  for (const seg of visible) {
    const [left, width] = span(Math.max(seg.start_sec, lo), Math.min(seg.end_sec, hi));
    c.fillStyle = s.colorOf(seg.class);
    c.fillRect(left, 0, width, h);
    if (seg.needs_review) {
      // Hatched: a draft segment still waiting for a person.
      c.save();
      c.beginPath();
      c.rect(left, 0, width, h);
      c.clip();
      c.strokeStyle = 'rgba(0,0,0,0.6)';
      c.lineWidth = 1;
      for (let d = left - h; d < left + width; d += 5) {
        c.beginPath();
        c.moveTo(d, h);
        c.lineTo(d + h, 0);
        c.stroke();
      }
      c.restore();
    }
  }

  if (s.windowSecs !== null) {
    // Edges, so two touching segments of one class still read as two.
    c.fillStyle = 'rgba(0,0,0,0.65)';
    for (const seg of visible) c.fillRect(x(seg.start_sec), 0, 1, h);
    // A tick every second.
    c.fillStyle = 'rgba(255,255,255,0.5)';
    for (let t = Math.ceil(lo); t <= hi; t++) c.fillRect(x(t), h - 5, 1, 5);
  }

  for (const [a, b] of overlaps(s.labels)) {
    const from = b.start_sec;
    const to = Math.min(a.end_sec, b.end_sec);
    if (to <= lo || from >= hi) continue;
    const width = Math.max(6, x(to) - x(from));
    const left = (x(from) + x(to)) / 2 - width / 2;
    c.fillStyle = '#000';
    c.fillRect(left, 0, width, h);
    c.fillStyle = OVERLAP;
    c.fillRect(left, 0, width, 3);
    c.fillRect(left, h - 3, width, 3);
    for (let d = left; d < left + width; d += 4) c.fillRect(d, 3, 1, h - 6);
  }

  const p = s.pending;
  if (p && p.kind !== 'change') {
    const a = Math.min(p.start, s.playhead);
    const b = Math.max(p.start, s.playhead);
    c.globalAlpha = p.kind === 'open' ? 0.6 : 0.35;
    c.fillStyle = p.kind === 'open' ? s.colorOf(p.cls) : '#ffffff';
    c.fillRect(span(a, b)[0], 0, span(a, b)[1], h);
    c.globalAlpha = 1;
    c.fillStyle = '#fff';
    for (let y = 0; y < h; y += 4) c.fillRect(x(p.start), y, 1, 2);
  }

  const chosen = s.selected === null ? undefined : s.labels[s.selected];
  if (chosen && chosen.end_sec > lo && chosen.start_sec < hi) {
    const [left, width] = span(Math.max(chosen.start_sec, lo), Math.min(chosen.end_sec, hi), 3);
    c.strokeStyle = '#fff';
    c.lineWidth = 2;
    c.strokeRect(left + 1, 1, width - 2, h - 2);
  }

  // The playhead: white with a black outline, so it shows on every colour.
  c.fillStyle = '#000';
  c.fillRect(x(s.playhead) - 2, 0, 4, h);
  c.fillStyle = '#fff';
  c.fillRect(x(s.playhead) - 1, 0, 2, h);
}
