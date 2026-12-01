// The labelling screen: the tool's own player controls around the video, the
// two segment strips, the classes with their definitions, and the segment list.
// Every key press becomes one function of core/session.ts.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { commandFor } from '../core/keys';
import { exampleUrl, type GroupField } from '../core/schema';
import { describe } from '../core/segments';
import * as session from '../core/session';
import type { Session } from '../core/session';
import { frameAt, frameTime, roundTime } from '../core/time';
import { watchUrl } from '../core/youtube';
import { Markdown } from './Markdown';
import { createLocalPlayer, createYouTubePlayer, type Player } from './players';
import type { Start } from './Setup';
import { drawStrip, timeAt, UNKNOWN_CLASS, type StripState } from './strip';

const CLOSEUP_SECS = 10;
const RATES = [0.25, 0.5, 1, 1.5, 2];
const FRAME_RATES = [24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60];
const COMMANDS: [string, string][] = [
  ['Space', 'Play / pause'], ['← →', 'Previous / next frame (1 second while playing)'], ['S', 'Mark; a class key labels from the mark to here'],
  ['E', 'Close the open label here'], ['C', 'Change the class of the segment'], ['K', 'Cut the segment here'],
  ['[ ]', 'Move the start / end here'], ['Delete', 'Delete the segment'], ['Esc', 'Cancel; clear the selection'], ['Ctrl+Z', 'Undo'],
];

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, '0')}`;
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function Labeler({ start, onExit }: { start: Start; onExit: (notice: string) => void }) {
  const { schema, schemaUrl, source } = start;
  const box = useRef<HTMLDivElement>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const [fps, setFps] = useState(60);
  const [fpsKnown, setFpsKnown] = useState(false);
  const [state, setState] = useState<Session | null>(null);
  const [rate, setRate] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [panel, setPanel] = useState<string | null>(null); // a class id, or 'guide'
  const [choosing, setChoosing] = useState<GroupField | null>(null);

  // The newest values, for the key handler and the drawing loop.
  const live = useRef({ state, player, fps, choosing });
  live.current = { state, player, fps, choosing };

  const colors = useMemo(() => new Map(schema.classes.map((c) => [c.id, c.color])), [schema]);
  const colorOf = (cls: string) => colors.get(cls) ?? UNKNOWN_CLASS;
  const group = schema.groupName;

  // Create the player, then a new label file for the video.
  useEffect(() => {
    let made: Player | null = null;
    let cancelled = false;
    (async () => {
      if (!box.current) return;
      try {
        let rateFound: number | null = null;
        if (source.kind === 'youtube') made = await createYouTubePlayer(box.current, source.id);
        else ({ player: made, fps: rateFound } = await createLocalPlayer(box.current, source.file));
        if (cancelled) return made.destroy();
        if (rateFound) {
          setFps(rateFound);
          setFpsKnown(true);
        }
        setPlayer(made);
        setState(session.startSession(session.newFile(source.id, watchUrl(source.id), roundTime(made.duration), schema.groupFields)));
      } catch (e) {
        if (!cancelled) onExit(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      made?.destroy();
    };
  }, []);

  /** The playhead as a stored time: the start of the frame on screen. */
  const now = () => {
    const { player: p, fps: f } = live.current;
    return p ? frameTime(p.frame(f), f) : 0;
  };
  const act = (step: (s: Session, t: number) => Session) => setState((s) => (s ? step(s, now()) : s));
  const seekTime = (t: number) => live.current.player?.seekFrame(frameAt(Math.max(0, t), live.current.fps), live.current.fps);

  // Keys.
  useEffect(() => {
    const classByKey = new Map(schema.classes.map((c) => [c.key.toLowerCase(), c.id]));
    const fieldByKey = new Map(schema.groupFields.map((f) => [f.key.toLowerCase(), f]));
    const onKey = (e: KeyboardEvent) => {
      const { player: p, fps: f, state: s, choosing: dialog } = live.current;
      const target = e.target as HTMLElement | null;
      // Typing in a field is not a command. The timeline is a field too, but it takes no typing.
      const typing = target && (/^(SELECT|TEXTAREA)$/.test(target.tagName) || (target instanceof HTMLInputElement && target.type !== 'range'));
      if (!p || !s || typing) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (dialog) {
        // While the chooser is open, only Esc does anything, so no key edits behind it.
        if (key === 'Escape') setChoosing(null);
        return e.preventDefault();
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && key === 'z') {
        e.preventDefault();
        return setState((x) => (x ? session.undo(x) : x));
      }
      // AltGr (which some keyboards need for [ and ]) reports as Ctrl+Alt: let it through.
      if ((e.ctrlKey || e.metaKey || e.altKey) && !e.getModifierState('AltGraph')) return;
      const step = (frames: number) => p.seekFrame(p.frame(f) + frames, f);
      const handlers: Record<string, () => void> = {
        ' ': () => (p.playing() ? p.pause() : p.play()),
        ArrowLeft: () => step(p.playing() ? -Math.round(f) : -1),
        ArrowRight: () => step(p.playing() ? Math.round(f) : 1),
        s: () => act(session.mark),
        e: () => act(session.close),
        c: () => act(session.startChange),
        k: () => act(session.cutHere),
        '[': () => act((x, t) => session.moveEdgeHere(x, 'start', t)),
        ']': () => act((x, t) => session.moveEdgeHere(x, 'end', t)),
        Delete: () => act(session.removeTarget),
        Backspace: () => act(session.removeTarget),
        Escape: () => {
          setChoosing(null);
          setState((x) => (x ? session.cancel(x) : x));
        },
        g: () => act((x, t) => session.startNextGroup(x, t, roundTime(p.duration), schema.groupFields, group)),
      };
      const cls = classByKey.get(key);
      const field = fieldByKey.get(key);
      const run = handlers[key] ?? (cls ? () => act((x, t) => session.pressClass(x, cls, t)) : field ? () => setChoosing(field) : null);
      if (!run) return;
      e.preventDefault();
      run();
    };
    // A clicked button or the dragged timeline keeps the keyboard, and would
    // then act on Space or the arrow keys itself. Give the keyboard back.
    const release = (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.closest('button') || (el instanceof HTMLInputElement && el.type === 'range'))) (document.activeElement as HTMLElement | null)?.blur();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('click', release);
    window.addEventListener('pointerup', release);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('click', release);
      window.removeEventListener('pointerup', release);
    };
  }, [schema]);

  // Warn before leaving with labels that are not saved anywhere.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if ((live.current.state?.changes ?? 0) > 0) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // The drawing loop: once per display frame, read the player and redraw what moves.
  const overview = useRef<HTMLCanvasElement>(null);
  const closeup = useRef<HTMLCanvasElement>(null);
  const timeLabel = useRef<HTMLSpanElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const stripState = (windowSecs: number | null): StripState | null => {
    const { state: s, player: p, fps: f } = live.current;
    if (!s || !p) return null;
    const g = session.currentGroup(s);
    return { labels: g.labels, groupStart: g.start_sec, groupEnd: g.end_sec, playhead: p.frame(f) / f, pending: s.pending, selected: s.selected, colorOf, windowSecs };
  };
  useEffect(() => {
    let handle = 0;
    const tick = () => {
      handle = requestAnimationFrame(tick);
      const { state: s, player: p, fps: f } = live.current;
      if (!s || !p) return;
      const frame = p.frame(f);
      const t = frame / f;
      if (timeLabel.current) timeLabel.current.textContent = `${clock(t)} / ${clock(p.duration)}   frame ${frame}`;
      if (slider.current && !dragging.current) slider.current.value = String(frame);
      for (const [canvas, secs] of [[overview.current, null], [closeup.current, CLOSEUP_SECS]] as const) {
        const st = stripState(secs);
        if (canvas && st) drawStrip(canvas, st);
      }
      if (p.playing() !== playingRef.current) setPlaying(p.playing());
      const at = session.groupAt(s.file, frameTime(frame, f));
      if (at !== null && at !== s.game) setState((x) => (x ? session.follow(x, frameTime(frame, f), group) : x));
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, []);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  const onStripClick = (windowSecs: number | null) => (e: MouseEvent) => {
    const st = stripState(windowSecs);
    const canvas = e.currentTarget as HTMLCanvasElement;
    if (!st) return;
    const t = timeAt(st, e.offsetX, canvas.clientWidth);
    seekTime(t);
    const index = st.labels.findIndex((seg) => seg.start_sec <= t && t < seg.end_sec);
    setState((x) => (x ? session.select(x, index >= 0 ? index : null) : x));
  };

  // Keep the selected row in view.
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => {
    table.current?.querySelector('tr.selected')?.scrollIntoView({ block: 'nearest' });
  }, [state?.selected, state?.game]);

  const current = state ? session.currentGroup(state) : null;
  const seconds = current ? session.secondsByClass(current) : new Map<string, number>();
  const total = [...seconds.values()].reduce((a, b) => a + b, 0) || 1;
  const shown = panel === 'guide' ? null : schema.classes.find((c) => c.id === panel);
  const open = state?.pending?.kind === 'open' ? state.pending : null;

  const leave = () => {
    if ((state?.changes ?? 0) > 0 && !window.confirm('Saving is not built yet, so these labels will be lost. Leave anyway?')) return;
    onExit('');
  };

  return (
    <div class="labeler">
      <header>
        <strong>{schema.project}</strong>
        <span>{source.id}</span>
        <span>{source.kind === 'youtube' ? 'YouTube player' : 'Local file'}{player ? ` · ${player.quality()}` : ''}</span>
        {current && <span>{cap(group)} {current.game_number} of {state?.file.games.length}</span>}
        {current && schema.groupFields.map((f) => (
          <button class="field" title={`Key ${f.key}`} onClick={() => setChoosing(f)}>
            {f.name}: {f.values.find((v) => v.id === current[f.id])?.name ?? String(current[f.id] ?? f.default)} <kbd>{f.key}</kbd>
          </button>
        ))}
        <span class="grow" />
        <span class="unsaved">Saving is not built yet: labels are lost when this page closes.</span>
        <button onClick={leave}>Close video</button>
      </header>

      <div class="left">
        <div class="video" ref={box}>{!player && <p class="loading">Loading the video…</p>}</div>
        <input
          class="timeline" type="range" min="0" step="1" ref={slider}
          max={player ? Math.max(0, Math.ceil(player.duration * fps) - 1) : 0}
          onPointerDown={() => (dragging.current = true)}
          onPointerUp={() => (dragging.current = false)}
          onInput={(e) => player?.seekFrame(Number(e.currentTarget.value), fps)}
          aria-label="Position in the video"
        />
        <div class="controls">
          <button onClick={() => (player?.playing() ? player.pause() : player?.play())}>{playing ? 'Pause' : 'Play'}</button>
          <span class="time" ref={timeLabel}>0:00.00</span>
          <label>Speed
            <select value={String(rate)} onChange={(e) => { const r = Number(e.currentTarget.value); setRate(r); player?.setRate(r); e.currentTarget.blur(); }}>
              {RATES.map((r) => <option value={String(r)}>{r}x</option>)}
            </select>
          </label>
          <label title="Label times are stored as frame starts at this rate. It cannot be changed once labelling has begun.">Frames per second
            <select value={String(fps)} disabled={(state?.changes ?? 0) > 0} onChange={(e) => { setFps(Number(e.currentTarget.value)); e.currentTarget.blur(); }}>
              {[...new Set([...FRAME_RATES, fps])].sort((a, b) => a - b).map((r) => <option value={String(r)}>{Math.round(r * 1000) / 1000}</option>)}
            </select>
          </label>
          {player && (fpsKnown
            ? <span class="note">measured from the file</span>
            : <span class="note warn">not reported by the player: set it to the video's frame rate before you start</span>)}
        </div>
        <div class="strip"><span>{cap(group)}</span><canvas ref={overview} onClick={onStripClick(null)} /></div>
        <div class="strip tall"><span>{CLOSEUP_SECS}s</span><canvas ref={closeup} onClick={onStripClick(CLOSEUP_SECS)} /></div>
        <p class="pending">
          {open ? <>Open label: <b style={{ color: colorOf(open.cls) }}>{open.cls}</b> from {open.start.toFixed(3)}s</>
            : state?.pending?.kind === 'mark' ? <>Mark at {state.pending.start.toFixed(3)}s: press a class key</>
            : state?.pending?.kind === 'change' ? <>Changing a class: press a class key</>
            : <>No open label</>}
        </p>
        <p class="status" role="status">{state?.message ?? ''}</p>
      </div>

      <div class="right">
        <section class="classes">
          <h3>Classes <button class="link" onClick={() => setPanel(panel === 'guide' ? null : 'guide')}>How to choose</button></h3>
          <ul>
            {schema.classes.map((c) => (
              <li>
                <button class={panel === c.id ? 'on' : ''} onClick={() => setPanel(panel === c.id ? null : c.id)} title="Show the definition">
                  <kbd>{c.key}</kbd><i style={{ background: c.color }} />{c.id}
                  <span class="secs">{seconds.get(c.id) ? `${(seconds.get(c.id) ?? 0).toFixed(1)}s` : ''}</span>
                  <span class="bar" style={{ width: `${((seconds.get(c.id) ?? 0) / total) * 100}%`, background: c.color }} />
                </button>
              </li>
            ))}
          </ul>
          {panel === 'guide' && <div class="definition"><Markdown source={schema.guide || 'This schema has no guide.'} /></div>}
          {shown && (
            <div class="definition">
              <h4><i style={{ background: shown.color }} />{shown.id}</h4>
              <Markdown source={shown.definition || 'This class has no definition.'} />
              {shown.examples.map((ex) => (
                <figure>
                  <img src={imageAddress(schemaUrl, ex.image)} alt={ex.caption} loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} />
                  <figcaption>{ex.caption}{ex.credit && <small> ({ex.credit})</small>}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </section>

        <section class="segments">
          <h3>Labels in this {group} ({current?.labels.length ?? 0})</h3>
          <div class="table" ref={table}>
            <table>
              <thead><tr><th>Start</th><th>End</th><th>Class</th></tr></thead>
              <tbody>
                {current?.labels.map((seg, i) => (
                  <tr
                    class={state?.selected === i ? 'selected' : ''} title={describe(seg) + (seg.needs_review ? ' (needs review)' : '')}
                    onClick={() => setState((x) => (x ? session.select(x, i) : x))} onDblClick={() => seekTime(seg.start_sec)}
                  >
                    <td>{seg.start_sec.toFixed(3)}</td><td>{seg.end_sec.toFixed(3)}</td>
                    <td style={{ background: colorOf(seg.class) }}>{seg.class}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section class="keys">
          <h3>Keys</h3>
          <dl>
            {COMMANDS.map(([k, what]) => <><dt>{k}</dt><dd>{what}</dd></>)}
            <dt>G</dt><dd>Start the next {group} here</dd>
            {schema.groupFields.map((f) => <><dt>{f.key}</dt><dd>Set the {f.name.toLowerCase()}</dd></>)}
          </dl>
          <p>Strips: click to jump and select. Hatched = needs review, red = overlap, dark = unlabelled.</p>
        </section>
      </div>

      {choosing && current && (
        <div class="dialog" onClick={() => setChoosing(null)}>
          <div onClick={(e) => e.stopPropagation()}>
            <h3>{choosing.name} of {group} {current.game_number}</h3>
            {choosing.values.map((v) => (
              <button
                class={current[choosing.id] === v.id ? 'on' : ''}
                onClick={() => { setState((x) => (x ? session.setGroupField(x, choosing, v.id) : x)); setChoosing(null); }}
              >{v.name}</button>
            ))}
            <p>Esc closes this.</p>
          </div>
        </div>
      )}
    </div>
  );
}

/** The address of an example image, or nothing if it cannot be built (the image is then not shown). */
function imageAddress(schemaUrl: string, image: string): string | undefined {
  try {
    return exampleUrl(schemaUrl, image);
  } catch {
    return undefined;
  }
}

// A schema key that is also a command would never reach its class. loadSchema
// refuses such a schema; this keeps the two lists from drifting apart unseen.
for (const [key] of COMMANDS) if (key.length === 1 && !commandFor(key)) throw new Error(`The key ${key} is listed as a command but is not reserved`);
