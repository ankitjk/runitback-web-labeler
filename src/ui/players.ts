// The two video sources behind the tool's own player controls.
//
// - YouTube: the picture is drawn by YouTube's embedded player with its own
//   controls hidden. The page can only ask it for the time and tell it to seek.
// - Local: a video file the person opened from their own disk, in a <video>
//   element. The browser says which frame it presented.
//
// Both are driven by frame number, so the keys behave the same in each.

import { COMMON_RATES } from '../core/time';

export interface Player {
  kind: 'youtube' | 'local';
  /** Length of the video in seconds, as the player reports it. */
  duration: number;
  /** The time the player reports now, in seconds. */
  time(): number;
  /** The frame on screen now, counting from 0, at the given frame rate. */
  frame(fps: number): number;
  /** Show frame n. Seeks to the middle of the frame, so a rounding error cannot land on its neighbour. */
  seekFrame(n: number, fps: number): void;
  play(): void;
  pause(): void;
  playing(): boolean;
  /** Playing, paused, or anything else (not started, loading, ended). */
  state(): 'playing' | 'paused' | 'other';
  setRate(rate: number): void;
  /** What the player says about the stream it is showing (YouTube: "hd1080", "medium", ...; local: width x height). */
  quality(): string;
  /** [width, height] of the video in pixels, or null when the player does not report it (YouTube). */
  resolution(): [number, number] | null;
  /**
   * YouTube: the id of the video the player is showing now. The embedded
   * player can move to another video by itself (its "More videos" panel, the
   * suggestions at the end). Null when it does not say, and on a local file.
   */
  showing(): string | null;
  /** YouTube: the title of the video being labelled, once the player knows it. Null otherwise, and on a local file. */
  title(): string | null;
  /**
   * YouTube: start loading the video being labelled again, playing from the
   * given time. The caller waits until the player reports that video at that
   * time, then pauses it: just after loading, the player reports time 0.
   */
  restore(seconds: number): void;
  destroy(): void;
}

/** The video id in the address the player gives for what it is showing. */
function shownId(address: string): string | null {
  try {
    return new URL(address).searchParams.get('v');
  } catch {
    return null;
  }
}

const clampFrame = (n: number, fps: number, duration: number) => Math.max(0, Math.min(n, Math.max(0, Math.ceil(duration * fps) - 1)));

// ---- YouTube -------------------------------------------------------------------

interface YTPlayer {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getPlaybackQuality(): string;
  getVideoUrl(): string;
  /** Not in YouTube's documentation, so it may be missing: the title is then simply not known. */
  getVideoData?(): { video_id?: unknown; title?: unknown } | undefined;
  loadVideoById(options: { videoId: string; startSeconds: number }): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  mute(): void;
  setPlaybackRate(rate: number): void;
  destroy(): void;
}
interface YTApi {
  Player: new (element: HTMLElement, options: Record<string, unknown>) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<YTApi> | null = null;
function youTubeApi(): Promise<YTApi> {
  api ??= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    window.onYouTubeIframeAPIReady = () => (window.YT ? resolve(window.YT) : reject(new Error('The YouTube player did not start')));
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      api = null;
      reject(new Error('Could not reach YouTube to load its player'));
    };
    document.head.appendChild(script);
  });
  return api;
}

const YT_ERRORS: Record<number, string> = {
  2: 'YouTube did not accept this video id',
  5: 'YouTube could not play this video in the browser',
  100: 'This video was removed or is private',
  101: 'The owner of this video does not allow it to be played on other sites. Download it and open the file instead.',
  150: 'The owner of this video does not allow it to be played on other sites. Download it and open the file instead.',
};

export async function createYouTubePlayer(container: HTMLElement, id: string): Promise<Player> {
  const YT = await youTubeApi();
  const holder = document.createElement('div');
  container.replaceChildren(holder);
  const yt = await new Promise<YTPlayer>((resolve, reject) => {
    const player: YTPlayer = new YT.Player(holder, {
      width: '100%',
      height: '100%',
      videoId: id,
      playerVars: { controls: 0, rel: 0, playsinline: 1, disablekb: 1, iv_load_policy: 3, fs: 0 },
      events: {
        onReady: () => resolve(player),
        onError: (e: { data: number }) => reject(new Error(YT_ERRORS[e.data] ?? `YouTube player error ${e.data}`)),
      },
    });
  });
  // The length is not known until YouTube has loaded the video's details.
  let duration = 0;
  for (let i = 0; i < 100 && !(duration > 0); i++) {
    duration = yt.getDuration();
    if (!(duration > 0)) await new Promise((r) => setTimeout(r, 100));
  }
  if (!(duration > 0)) throw new Error('YouTube did not report the length of this video');

  // A click on the embedded player gives it the keyboard. Take it back, so the
  // tool's keys keep working.
  // YouTube's player starts playing when it is moved before it has ever played. A move is not a
  // request to play: when that happens, pause it again on the frame it was sent to.
  let moved: { seconds: number; until: number } | null = null;
  const refocus = window.setInterval(() => {
    if (document.activeElement instanceof HTMLIFrameElement) document.activeElement.blur();
    if (moved && performance.now() > moved.until) moved = null;
    if (moved && yt.getPlayerState() === 1) {
      const { seconds } = moved;
      moved = null;
      yt.pauseVideo();
      yt.seekTo(seconds, true);
    }
  }, 200);

  return {
    kind: 'youtube',
    duration,
    time: () => yt.getCurrentTime(),
    // The time YouTube reports lies inside the frame it shows (measured; see the README).
    frame: (fps) => Math.floor(yt.getCurrentTime() * fps + 1e-6),
    seekFrame: (n, fps) => {
      const seconds = (clampFrame(n, fps, duration) + 0.5) / fps;
      const state = yt.getPlayerState();
      if (state === -1 || state === 5) moved = { seconds, until: performance.now() + 5000 }; // not started, or only cued
      else if (moved) moved.seconds = seconds; // moved again while that first move is still settling
      yt.seekTo(seconds, true);
    },
    play: () => {
      moved = null; // the person asked for it
      yt.playVideo();
    },
    pause: () => yt.pauseVideo(),
    // While a first move is being settled the player may report playing; nobody asked it to, and it is about to be paused.
    playing: () => !moved && (yt.getPlayerState() === 1 || yt.getPlayerState() === 3),
    state: () => (yt.getPlayerState() === 1 ? 'playing' : yt.getPlayerState() === 2 ? 'paused' : 'other'),
    setRate: (rate) => yt.setPlaybackRate(rate),
    quality: () => yt.getPlaybackQuality() ?? '',
    resolution: () => null,
    showing: () => {
      try {
        return shownId(yt.getVideoUrl());
      } catch {
        return null;
      }
    },
    title: () => {
      try {
        const data = yt.getVideoData?.();
        // Only the title of the video being labelled: the player can be showing another one.
        return data && data.video_id === id && typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null;
      } catch {
        return null;
      }
    },
    restore: (seconds) => yt.loadVideoById({ videoId: id, startSeconds: Math.max(0, seconds) }),
    destroy: () => {
      window.clearInterval(refocus);
      yt.destroy();
    },
  };
}

// ---- A local file ---------------------------------------------------------------


/**
 * The frame rate, from the times of frames presented one after another.
 * 60 and 59.94 differ by one part in a thousand, so the rate is taken over
 * the whole stretch (first frame to last, counting skipped frames), then
 * matched to the nearest common rate if it is within 0.3% of one.
 */
export function rateFromFrameTimes(times: number[]): number | null {
  const steps = times.slice(1).map((t, i) => t - (times[i] ?? 0)).filter((d) => d > 0);
  const typical = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)];
  if (steps.length < 5 || !typical) return null;
  const frames = steps.reduce((n, d) => n + Math.max(1, Math.round(d / typical)), 0);
  const rate = frames / steps.reduce((a, b) => a + b, 0);
  const nearest = COMMON_RATES.reduce((best, c) => (Math.abs(c - rate) < Math.abs(best - rate) ? c : best));
  return Math.abs(nearest - rate) / nearest < 0.003 ? nearest : Math.round(rate * 1000) / 1000;
}

/**
 * The frame rate of a video, found by playing a short stretch and timing the
 * frames the browser presents. Browsers do not report it. Null when the
 * browser cannot say which frame it presented.
 */
async function measureFps(video: HTMLVideoElement): Promise<number | null> {
  if (!('requestVideoFrameCallback' in video)) return null;
  const times: number[] = [];
  let stop = false;
  const onFrame = (_now: number, meta: { mediaTime: number }) => {
    times.push(meta.mediaTime);
    if (!stop) video.requestVideoFrameCallback(onFrame);
  };
  video.requestVideoFrameCallback(onFrame);
  try {
    await video.play();
    const started = performance.now();
    while (times.length < 40 && performance.now() - started < 3000) await new Promise((r) => setTimeout(r, 50));
  } catch {
    // Playing was refused; fall through with whatever was collected.
  }
  stop = true;
  video.pause();
  video.currentTime = 0;
  return rateFromFrameTimes(times);
}

export async function createLocalPlayer(container: HTMLElement, file: Blob | string): Promise<{ player: Player; fps: number | null }> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const url = typeof file === 'string' ? file : URL.createObjectURL(file);
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('The browser could not open this video file.'));
    video.src = url;
  });
  // A length or size the browser cannot state would be written into the label file as it is.
  if (!(Number.isFinite(video.duration) && video.duration > 0)) throw new Error('The browser could not tell how long this video file is. Try an .mp4 copy.');
  if (!(video.videoWidth > 0 && video.videoHeight > 0)) throw new Error('This file has no picture the browser can show.');
  container.replaceChildren(video);
  const fps = await measureFps(video);

  // The frame the browser last presented, when it can say.
  let presented: number | null = null;
  let alive = true;
  if ('requestVideoFrameCallback' in video) {
    const onFrame = (_now: number, meta: { mediaTime: number }) => {
      presented = meta.mediaTime;
      if (alive) video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
  }
  video.onseeking = () => {
    presented = null; // until the new frame is presented, go by the seek target
  };

  const duration = video.duration;
  return {
    fps,
    player: {
      kind: 'local',
      duration,
      time: () => presented ?? video.currentTime,
      frame: (rate) => (presented !== null ? Math.round(presented * rate) : Math.floor(video.currentTime * rate + 1e-6)),
      seekFrame: (n, rate) => {
        presented = null; // until the new frame is presented, go by the seek target
        video.currentTime = (clampFrame(n, rate, duration) + 0.5) / rate;
      },
      play: () => void video.play(),
      pause: () => video.pause(),
      playing: () => !video.paused && !video.ended,
      state: () => (video.ended ? 'other' : video.paused ? 'paused' : 'playing'),
      setRate: (rate) => {
        video.playbackRate = rate;
      },
      quality: () => `${video.videoWidth}x${video.videoHeight}`,
      resolution: () => [video.videoWidth, video.videoHeight],
      showing: () => null,
      title: () => null,
      restore: () => {},
      destroy: () => {
        alive = false;
        video.pause();
        video.removeAttribute('src');
        video.load();
        if (typeof file !== 'string') URL.revokeObjectURL(url);
      },
    },
  };
}
