# web-labeler

A video labelling tool that runs in the browser. You watch a video and mark
time segments with classes; the tool writes one JSON label file per video. The
classes come from a schema file, so the tool is not tied to any one project.

**Status: in progress.** You can open a video and label it, but **nothing can
be saved yet**, so it is not usable for real work. Built so far: the labelling
screen (a custom player over YouTube's embedded player or over a video file
from your disk, the keys, the segment strips and list), the label-file logic
tested against the shared cases, and a timing measurement (`measure/`). Not
built: saving and re-opening a label file, the checks specific to YouTube
mode, and the public site.

## Plan

- Two ways to watch the video, with the same keys and the same label file:
  an embedded YouTube player, or a video file you open from your own disk.
  Videos are never uploaded or hosted by this project.
- The label file follows "label format 1", defined in
  [RunItBack](https://github.com/ankitjk/RunItBack/tree/main/label_format)
  together with test cases every tool must pass.
- Built with Vite, TypeScript and Preact, hosted on GitHub Pages.

## Timing measurement

Before building, we measured how far the time a player reports is from the
frame it shows. The test page records its own browser tab while driving the
player; a script then matches each recorded picture against a local copy of
the same video to find the frame that was really on screen.

One run, 2026-12-01 05:45 UTC: Chrome 156 on macOS, embedded YouTube player
960x540 on a 2x screen, 1080p stream, one 60 fps video (YouTube id
`XUkRx6CpL04`, 10 min 46 s), 445 samples, 15 dropped because the picture was
still. Error is reported time minus the start
time of the frame shown; one frame is 16.7 ms.

| Situation | Samples | Result |
|---|---|---|
| Paused after a seek | 85 | 83 inside the frame shown; one 4 ms early; one 50 ms late (unexplained) |
| Stepping by 1/60 s | 50 steps | each step advanced exactly 1 frame |
| Stepping by 1/30 s | 50 steps | each step advanced exactly 2 frames |
| Stepping by 0.1 s | 50 steps | each step advanced exactly 6 frames |
| Playing at 1x | 60 | reported time 27 to 56 ms behind the picture (median 54 ms, about 3 frames) |
| Playing at 0.5x | 60 | median 15 ms behind; from 24 ms to 1 ms behind |
| Playing at 0.25x | 60 | median 8 ms behind; from 18 ms behind to 2 ms ahead |

Not measured: other browsers, other videos, lower-quality streams, and a
local file in a normal (non-headless) browser.

To run the measurement yourself you need Python, [uv](https://docs.astral.sh/uv/) and a
local copy of the video:

```
python3 -m http.server 8770 --directory measure
# open http://localhost:8770/?arm=youtube&v=<video id> in Chrome, share the tab, wait for "Done"
uv run measure/analyze.py report <capture.json> <video.mp4>
```

## Development

Needs Node 24 or newer (the tests run on Node 24).

```
npm install
npm run dev      # serve the page locally; it prints the address
npm run check    # type check
npm test         # tests, including the shared label-format cases
npm run build    # build the site into dist/
```

To try the page, start `npm run dev` and open the address it prints with a
schema, for example the made-up one used by the tests:

```
http://localhost:5173/?schema=/test/fixtures/schema.json
```

A real project gives its own schema address. RunItBack's is
`https://raw.githubusercontent.com/ankitjk/RunItBack/main/label_format/schemas/runitback.json`.
