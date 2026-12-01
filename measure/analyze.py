# /// script
# requires-python = ">=3.11"
# dependencies = ["opencv-python-headless>=4.9", "numpy>=1.26"]
# ///
"""Work out how far a player's reported time is from the frame it showed.

Reads a capture file saved by index.html and the local copy of the same video.
For each sample it finds the local frame that looks most like the captured
picture, and reports: reported time minus that frame's time.

Run with uv, which installs OpenCV and NumPy for this script only:

    uv run measure/analyze.py report <capture.json> <video.mp4> [--json out.json]
    uv run measure/analyze.py self-test <video.mp4>
    uv run measure/analyze.py times <labels.json> > measure/local/times.json

Nothing is written next to the video or the label file.
"""

import argparse
import base64
import json
import random
import statistics
import sys

import cv2
import numpy as np

THUMB = (320, 180)
# The part of the picture compared: a band that avoids the title bar a paused
# YouTube player draws at the top and whatever it draws along the bottom.
BAND = (0.18, 0.72)
ICON = (0.40, 0.60)
# A frame is "as good as the best" when its score is within 2% of the best
# score (plus a small floor). On a still picture every frame scores alike, so
# many tie and the sample is dropped.
TIE = 1.02
FLOOR = 0.002


def feature(img_bgr: np.ndarray) -> np.ndarray:
    """A small grey picture, brightness and contrast evened out."""
    small = cv2.resize(img_bgr, THUMB, interpolation=cv2.INTER_AREA)
    grey = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY).astype(np.float32)
    band = grey[int(THUMB[1] * BAND[0]) : int(THUMB[1] * BAND[1])]
    # Leave out the middle, where YouTube draws its play and pause icon.
    w = THUMB[0]
    band = np.concatenate([band[:, : int(w * ICON[0])], band[:, int(w * ICON[1]) :]], axis=1)
    return (band - band.mean()) / (band.std() + 1e-6)


class Video:
    def __init__(self, path: str):
        self.cap = cv2.VideoCapture(path)
        if not self.cap.isOpened():
            sys.exit(f"Could not open video: {path}")
        self.fps = self.cap.get(cv2.CAP_PROP_FPS)
        self.frames = int(self.cap.get(cv2.CAP_PROP_FRAME_COUNT))
        self._cache: dict[int, np.ndarray] = {}

    def features(self, first: int, last: int) -> dict[int, np.ndarray]:
        """Features of frames first..last inclusive, decoded in order."""
        first, last = max(0, first), min(self.frames - 1, last)
        missing = [f for f in range(first, last + 1) if f not in self._cache]
        if missing:
            self.cap.set(cv2.CAP_PROP_POS_FRAMES, missing[0])
            for f in range(missing[0], missing[-1] + 1):
                ok, img = self.cap.read()
                if not ok:
                    break
                self._cache[f] = feature(img)
        found = {f: self._cache[f] for f in range(first, last + 1) if f in self._cache}
        if len(self._cache) > 4000:  # keep memory bounded; the frames just asked for stay
            self._cache = dict(found)
        return found


def match(video: Video, picture: np.ndarray, centre_sec: float, window_sec: float) -> dict:
    """The local frame most like the picture, searched around centre_sec."""
    target = feature(picture)
    while True:
        lo = round((centre_sec - window_sec) * video.fps)
        hi = round((centre_sec + window_sec) * video.fps)
        feats = video.features(lo, hi)
        scores = {f: float(np.abs(v - target).mean()) for f, v in feats.items()}
        best = min(scores, key=scores.get)
        at_edge = best in (min(scores), max(scores)) and min(scores) > 0 and max(scores) < video.frames - 1
        if not at_edge or window_sec >= 8:
            break
        window_sec *= 2  # the best match is at the edge: look further
    ties = sorted(f for f, s in scores.items() if s <= scores[best] * TIE + FLOOR)
    return {"frame": best, "score": scores[best], "ties": ties, "at_edge": at_edge}


def decode_thumb(data_url: str) -> np.ndarray:
    raw = base64.b64decode(data_url.split(",", 1)[1])
    return cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)


def summary(values_ms: list[float]) -> str:
    if not values_ms:
        return "no samples"
    v = sorted(values_ms)
    pick = lambda p: v[min(len(v) - 1, int(p * len(v)))]  # noqa: E731
    return (
        f"n={len(v)}  median {statistics.median(v):+.0f} ms  5%..95% {pick(0.05):+.0f}..{pick(0.95):+.0f} ms  "
        f"min {v[0]:+.0f}  max {v[-1]:+.0f}  largest |error| {max(abs(v[0]), abs(v[-1])):.0f} ms"
    )


def report(args):
    data = json.load(open(args.capture))
    meta, log, samples = data["meta"], data["log"], data["samples"]
    video = Video(args.video)
    fps = video.fps
    frame_ms = 1000 / fps
    print(f"Capture: {meta['arm']} arm, {meta['date']}, player {meta['playerSize']}, "
          f"capture frame {meta.get('captureFrameSize')}, window {meta['viewport']}, "
          f"capture scale {meta.get('captureScale')}, screen scale {meta['devicePixelRatio']}")
    print(f"Browser: {meta['userAgent']}")
    print(f"Player quality by part: {meta['qualities']}")
    print(f"Video: {video.frames} frames at {fps:g} fps. Player duration {meta['duration']:.3f}s, "
          f"local {video.frames / fps:.3f}s.")
    print(f"Error = reported time - start time of the frame shown. One frame is {frame_ms:.1f} ms.\n")

    index = {row[0]: i for i, row in enumerate(log)}
    # For each log row, the page-clock time at which its reported value first appeared.
    since = []
    for i, row in enumerate(log):
        since.append(since[i - 1] if i and log[i - 1][2] == row[2] else row[1])

    results = []
    unread = 0
    for s in samples:
        if s["phase"] == "check":
            continue
        if s["seq"] is None or s["seq"] not in index:
            unread += 1
            continue
        i = index[s["seq"]]
        _, clock, reported, state, rate, presented = log[i]
        if not 0 <= reported <= video.frames / fps:
            unread += 1
            continue
        m = match(video, decode_thumb(s["thumb"]), reported, 1.5 if s["phase"] == "play" else 1.0)
        r = {k: v for k, v in s.items() if k != "thumb"}
        r.update(reported=reported, frame=m["frame"], ties=len(m["ties"]), at_edge=m["at_edge"], score=m["score"],
                 ambiguous=len(m["ties"]) > 1 or m["at_edge"],
                 error_ms=(reported - m["frame"] / fps) * 1000)
        if s["phase"] == "play":
            guess = reported + (clock - since[i]) / 1000 * rate
            r["extrapolated_error_ms"] = (guess - m["frame"] / fps) * 1000
        if presented is not None:
            r["browser_frame"] = round(presented * fps)
        results.append(r)

    clear = [r for r in results if not r["ambiguous"]]
    print(f"Samples: {len(results)} read, {unread} with an unreadable counter, "
          f"{len(results) - len(clear)} dropped because several local frames matched equally well.\n")

    with_truth = [r for r in clear if "browser_frame" in r and r["phase"] != "play"]
    if with_truth:
        exact = sum(r["frame"] == r["browser_frame"] for r in with_truth)
        near = sum(abs(r["frame"] - r["browser_frame"]) <= 1 for r in with_truth)
        print("Check of the matching itself (paused and stepping samples; the browser says which frame it presented):")
        print(f"  matched frame equals the browser's frame in {exact} of {len(with_truth)}; within one frame in {near}.\n")

    print("Paused after a seek:")
    print("  " + summary([r["error_ms"] for r in clear if r["phase"] == "paused"]))
    for src in ("given", "random"):
        part = [r["error_ms"] for r in clear if r["phase"] == "paused" and r.get("from") == src]
        if part:
            print(f"    {src} times: " + summary(part))

    print("\nStepping (frames the picture advanced per step; a step that works shows one value):")
    for name in ("1/60", "1/30", "0.1"):
        seqs: dict[float, list] = {}
        for r in results:
            if r["phase"] == "step" and r["step"] == name:
                seqs.setdefault(r["base"], []).append(r)
        moves: dict[int, int] = {}
        for rows in seqs.values():
            rows.sort(key=lambda r: r["k"])
            for a, b in zip(rows, rows[1:]):
                if b["k"] == a["k"] + 1 and not a["ambiguous"] and not b["ambiguous"]:
                    d = b["frame"] - a["frame"]
                    moves[d] = moves.get(d, 0) + 1
        errs = [r["error_ms"] for r in clear if r["phase"] == "step" and r["step"] == name]
        print(f"  step {name}s: advanced {dict(sorted(moves.items()))}")
        print("    " + summary(errs))

    print("\nPlaying:")
    for rate in (1, 0.5, 0.25):
        part = [r for r in clear if r["phase"] == "play" and r["rate"] == rate]
        print(f"  {rate}x as reported:   " + summary([r["error_ms"] for r in part]))
        print(f"  {rate}x extrapolated:  " + summary([r["extrapolated_error_ms"] for r in part]))
    playing = [(log[i][1], log[i][2]) for i in range(1, len(log)) if log[i][3] == 1 and log[i][2] != log[i - 1][2]]
    gaps = [b[0] - a[0] for a, b in zip(playing, playing[1:]) if b[0] - a[0] < 2000]
    if gaps:
        print(f"  While playing, the reported time changed every {statistics.median(gaps):.0f} ms (median), "
              f"longest {max(gaps):.0f} ms.")

    if args.json:
        json.dump({"meta": meta, "results": results}, open(args.json, "w"), indent=1)
        print(f"\nPer-sample results written to {args.json}")


def self_test(args):
    """Can the matching find a frame it was given? Uses pictures made from the video itself."""
    video = Video(args.video)
    cap = cv2.VideoCapture(args.video)
    rng = random.Random(7)
    right = clear = 0
    n = 40
    for _ in range(n):
        truth = rng.randrange(600, video.frames - 600)
        cap.set(cv2.CAP_PROP_POS_FRAMES, truth)
        _, img = cap.read()
        small = cv2.resize(img, THUMB, interpolation=cv2.INTER_LINEAR)
        _, jpg = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 80])
        picture = cv2.imdecode(jpg, cv2.IMREAD_COLOR)
        centre = truth / video.fps + rng.uniform(-0.6, 0.6)
        m = match(video, picture, centre, 1.0)
        if len(m["ties"]) == 1:
            clear += 1
            right += m["frame"] == truth
        elif truth not in m["ties"]:
            print(f"  frame {truth}: not among the {len(m['ties'])} tied frames")
    print(f"{n} pictures made from the video: {clear} had one clear match, of which {right} were the right frame. "
          f"{n - clear} matched several frames equally (still pictures) and would be dropped.")


def times(args):
    """50 segment boundaries from a label file, spread over the video, as JSON."""
    data = json.load(open(args.labels))
    starts = sorted({s["start_sec"] for g in data["games"] for s in g["labels"] if s["start_sec"] > 5})
    rng = random.Random(7)
    print(json.dumps(sorted(rng.sample(starts, min(50, len(starts))))))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="command", required=True)
    r = sub.add_parser("report"); r.add_argument("capture"); r.add_argument("video"); r.add_argument("--json")
    r.set_defaults(run=report)
    s = sub.add_parser("self-test"); s.add_argument("video"); s.set_defaults(run=self_test)
    t = sub.add_parser("times"); t.add_argument("labels"); t.set_defaults(run=times)
    args = p.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
