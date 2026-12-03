# runitback-web-labeler

RunItBack's labeller for Super Smash Bros. Ultimate sets. It runs in the
browser, hosted on GitHub Pages from a public repo. A person watches a set and
marks time segments with scene classes; the tool writes one JSON label file
per video, which RunItBack imports as training data.

The repo was named `web-labeler` until 2026-12-02, and the owner's folder
for it still is. The keys of the browser's storage start with
`runitback-web-labeler:`. The store is shared by every site on
`ankitjk.github.io`, so the prefix is what keeps this site's items apart.

**It is Smash-specific** (decided 2026-12-02; until then it was built as a
general-purpose tool, and the commits up to pull request 8 follow that rule).
The page may name RunItBack and Smash, and may have features only RunItBack
needs. RunItBack's desktop tool (`tools/scene_labeler.py`) could become a
general-purpose labeller one day. That is a possibility the owner is
considering, not a plan, and it would be that repo's work, not this one's.

What did not change: the classes, their keys, colours, definitions, example
stills and the stages are **read from RunItBack's schema file each time
labelling starts**, never written in this code.

## Fixed decisions

- **Two modes, same keys and same file format.**
  - YouTube: an embedded player. Times are approximate.
  - Local file: the user opens a video they downloaded. The goal is
    frame-exact times.
  - YouTube mode was measured once (one video, Chrome; figures and conditions
    in the README). Local-file mode has not been measured in a normal
    browser. Do not write "frame-exact", or a size for "approximate", in a
    doc or on the page beyond what `measure/` has produced.
- **Videos are never hosted by us.**
- **Each game records its mode and the handles of the people who edited it.**
  Never an email or a real name: the files are public.
  Once the receiving program is on (the owner's decisions, 2026-12-03), a
  labeller signs in with Discord before labelling, and the handle is a code
  the receiving program makes from their Discord id with a secret key
  (`rib-` and ten characters): the same for the same account. Nothing
  public ties it to the account; only the private record of what was sent
  holds the code and the Discord id together. The Discord username is not kept
  anywhere: not in a label file, the pass, the browser or the stored
  record. The Discord id is kept privately, with each file sent. Discord is
  never asked for an email address. Until the receiving program is on, and
  when a developer runs the page without one, the handle is a made-up name
  the person types.
  The exact fields (`mode`, `labelled_by`, `youtube_quality`, and `video_path`
  in a file this tool creates) are in the format's README, under "Written by
  the web labeller".
- **Unknown fields survive load and save** at file, game and segment level.
- **Gold labels are never made in YouTube mode.** A file with `role: "gold"`
  cannot be edited in YouTube mode, and a file cannot be marked gold while any
  of its games has `mode: "youtube"`.
- **A video RunItBack lists as not to be labelled is refused before the work**
  (the owner's decision, 2026-12-03): gold videos, videos already labelled,
  and videos RunItBack is measured on. The list is RunItBack's, published
  beside the schema (`VIDEOS_URL` in `src/core/project.ts`), and is read each
  time labelling starts; no video id is written in this code. When the list
  cannot be loaded, labelling does not start. A gold file is not stopped by
  "gold" or "benchmark" (told to the owner, who did not object; not a
  decision they stated). The receiving program refuses a listed video again,
  and a video someone else already sent unless the owner reopened it (a file
  in `reopen/` of the submissions repo).
- **The schema is loaded by URL** (decided 2026-11-30), not bundled. RunItBack's
  schema and example stills stay in RunItBack's repo. The page loads
  RunItBack's schema by default (`SCHEMA_URL` in `src/core/project.ts`), so a
  labeller never sees a schema address. A link may name another schema with
  `?schema=`, which is how the page is tried against the test schema; the
  first screen and the labelling screen then say the schema is not
  RunItBack's.
- **Stack** (decided 2026-11-30): Vite, TypeScript, Preact, tests with Vitest,
  deployed to GitHub Pages by a GitHub Action.

## The label format belongs to RunItBack

RunItBack is public (`github.com/ankitjk/RunItBack`). On the owner's machine
it is at `~/Projects/RunItBack`.

| What | Path in RunItBack |
|---|---|
| Format and edit rules | `label_format/README.md` |
| Shared test cases | `label_format/cases/` |
| RunItBack's schema and example stills | `label_format/schemas/` |
| The agreed plan | `docs/DEVELOPMENT.md`, "Community labelling: a web labeller" |
| Reference experience (keys, editing) | `tools/scene_labeler.py` |

- **Never edit the RunItBack repo from here.**
- This repo keeps a **copy** of the format's README and cases in
  `test/label_format/`, made by `npm run sync-cases`. `SOURCE.json` there
  records the RunItBack commit and a checksum of each file, and a test fails
  when the copy no longer matches. Never change the copy by hand.
- Every edit case and round-trip case must pass (`test/label_format.test.ts`).
  The import cases (`cases/import/`) are RunItBack's checks before it imports
  a file. They must pass too, against `src/core/importCheck.ts`, which the
  page uses to warn a labeller before a file is sent. They are written
  against RunItBack's own classes, so `schemas/runitback.json` is copied with
  them; the import-case runner is the only test that reads it. RunItBack's
  list of videos not to label (`schemas/runitback/videos.json`) is copied
  too, and one test checks this repo can read it.
- If a case looks wrong, or the format needs a change,
  message the RunItBack session (find it with ListAgents). Do not work around
  it here.

## Rules

- **No class or stage is written in the code.** The page may say "RunItBack",
  "Smash" and "set", but no class id, group-field id or stage name from
  RunItBack's schema appears in the source or the UI text: they come from the
  schema, so a class added or renamed in RunItBack needs no change here. What
  a group is called on screen comes from the schema's `group_name`. Code that
  needs to know one class from another (none does yet) asks the owner first.
  The copied cases, `measure/` and docs may name them. Tests use a made-up
  schema kept in this repo, so they need no network and do not break when
  RunItBack's classes change.
- **The tool's own keys are reserved.** The command keys (play, mark, cut,
  save and so on) belong to the tool. A schema that assigns one of them to a
  class or group field is refused with an error naming the key.
- **A schema is outside input.** Its Markdown and image paths are shown on the
  page, so they are sanitised: no script, no HTML passed through, images only
  from beside the schema file.
- **Format logic has no browser code in it.** Loading, saving, the five edits
  and file comparison are plain modules that run in Node, so the cases test
  the same code the page uses.
- **Never re-round a number on load.** Only times this tool's own edits create
  are rounded, to 4 decimals.
- **Rules are enforced in code, with a test**, not only written here. Examples:
  refusing gold in YouTube mode, keeping unknown fields, writing `mode` and
  `labelled_by`.
- **The page talks to four outside places only** (two until 2026-12-03, when
  the owner accepted the other two): YouTube (the embedded player); the host
  of the schema (`raw.githubusercontent.com` for RunItBack's schema and its
  example images, or the host a link's `?schema=` names); Discord, which the
  person is sent to in a small window to sign in; and the receiving program
  (`receiver/`, at `RECEIVER_URL`), which checks the sign-in and takes
  finished labels. No analytics, no tracking, no fonts or scripts from other hosts.
  Label files stay in the user's browser until the user saves them or sends
  them with "Complete".
- **The receiving program trusts nothing the page says.** Who a person is
  comes from Discord, and a file is checked again there with the same
  `src/core` code. Its secrets (the GitHub token, the key that signs passes,
  the key that makes handles, the Discord server's id) are set at Cloudflare
  and never written in this repo or pasted into a chat. The key that makes
  handles is never changed: changing it changes everyone's handle.
- **Measure before claiming.** Every figure in a doc carries its conditions
  (date, browser, mode, video, method) and says what was not measured. When
  the tool or method changes, mark old figures as measured under the old one.
  Hand-check a count before writing it down.
- **Refuse rather than guess.** When a loaded file breaks the format (or its
  `role`, `format` or schema disagrees with what the user is doing), stop with
  an error that names the file and the rule. Do not pick a side or repair it
  silently.
- **Don't claim what doesn't exist yet**: users, community labellers,
  reviewers, browser support that was not tested.
- **Never commit** videos, extracted frames, screen captures or credentials.
  Personal context about the owner goes in the gitignored `CLAUDE.local.md`,
  never in a committed file. The README is written for an outside reader.

## Asking the owner to confirm something visual

Say exactly what each mark on the page means and what precision matters. Check
the page shows the right frame and colours before sending it.

## Running things

Node 24 or newer (the tests workflow runs on Node 24). Install once with `npm install`.

| Command | Does |
|---|---|
| `npm run dev` | Serves the page locally and reloads it when a file is saved |
| `npm run check` | Type check. Runs twice: the whole project, then `src/core` alone without the browser's types, so browser code in the format logic fails |
| `npm test` | The tests (Vitest): `src/**/*.test.ts`, and `test/**/*.test.ts` which runs the shared cases |
| `npm run build` | Builds the site into `dist/` |
| `python3 scripts/check_secrets.py` | Scans every tracked file for keys and files that are never committed |
| `npm run sync-cases` | Copies the shared cases again from `~/Projects/RunItBack` at its `main` |
| `npm run check-cases` | Checks the copy against its recorded checksums, and says if RunItBack has newer cases |

Once per clone, turn on the commit hook that runs the scan on staged files:
`git config core.hooksPath scripts/hooks`. Use `git commit --no-verify` only
for a confirmed false alarm.

| Path | Holds |
|---|---|
| `src/core/` | Format logic: no browser code. `file.ts` loads and saves a label file, `segments.ts` holds the five edits, `time.ts` the stored times, `schema.ts` checks a schema, `keys.ts` lists the tool's own keys |
| `test/` | The case runner, the copied cases with RunItBack's schema (`label_format/`), and a made-up schema for the other tests (`fixtures/schema.json`) |
| `src/core/` (more) | `project.ts` names the project and its schema address. `session.ts` is the editing behaviour: every key press is one function there, and it records `mode` and `labelled_by` on each game it changes and checks a file before opening it (`openSession`). `guard.ts` decides what to do when YouTube's player shows another video. `importCheck.ts` holds RunItBack's checks before it imports a file. `autosave.ts` is the copy kept in the browser and the text of a saved file, `handle.ts` checks a handle. `markdown.ts` reads a schema's Markdown into data, `youtube.ts` reads a YouTube address |
| `src/ui/` | The page (Preact). `Setup.tsx` is the first screen, `Labeler.tsx` the labelling screen, `players.ts` the two video sources behind the tool's own controls, `storage.ts` the browser's storage, `download.ts` hands a file to the browser, `strip.ts` draws the segment strips, `Markdown.tsx` shows a schema's Markdown as elements (never as HTML text) |
| `src/core/` (sending) | `videos.ts` reads RunItBack's list of videos not to label, `submission.ts` is what the receiving program checks in a file, `signin.ts` the Discord sign-in address |
| `receiver/` | The receiving program, a Cloudflare Worker that is not part of the built site: `receive.ts` is all its logic (sign-in and taking a label file), `pass.ts` signs and reads passes, `wrangler.jsonc` its settings, `README.md` how to set it up. It imports `src/core`. Tested by `test/receiver.test.ts` with stand-ins for Discord and GitHub |
| `public/` | The page's icon, in two sizes, made from an image the owner supplied. Copied into the built site as it is |
| `measure/` | The timing measurement: a standalone page and a Python script, not part of the built site |
| `scripts/` | The key scan, git hooks and the case sync script |

## Workflow for every change

1. **Commit, push and create the GitHub repo only when the owner asks.**
2. **A significant change goes through a pull request** into `main`. The owner
   merges; never merge one yourself. Significant means anything that changes
   what the tool does or a number or claim in the docs. `main` is protected
   on GitHub (since 2026-12-01), so nothing can be pushed straight to it:
   every change, a typo included, goes through a pull request whose `tests`
   check has passed. No approving review is required, since a sole owner
   cannot approve their own pull request.
3. **Never rewrite history to hide a mistake.** Fix it in a new commit.
4. **Tests run on every pull request** and need nothing outside this repo: no
   video, no network, no RunItBack checkout. A test that reads a file from
   the owner's machine passes locally and fails on GitHub. Do not write a
   test count into the README: it goes stale and causes merge conflicts.
5. **After the owner says a pull request is merged:** pull `main`, check that
   git sees the branch as merged, then delete it locally and on GitHub. Never
   delete an unmerged branch without asking.
6. **Pushing publishes, and merging publishes the site.** Every push to
   `main` (every merged pull request) is built and put on GitHub Pages by
   the `deploy` workflow, at `https://ankitjk.github.io/runitback-web-labeler/`
   (GitHub Pages was turned on 2026-12-02). It runs
   the same steps as `tests` first (the two files repeat them: change both).
   So what a pull request changes on the page is public soon after the owner
   merges it. The repo is public, so any image taken from a
   video needs the owner's approval before a push, and binary files go in
   their own pull request, apart from code.
7. **A copied or generated file has a check that the tests run.** The sync
   script for the copied cases records the source commit and a checksum of
   each file, and a test fails when the copy no longer matches.
8. **Run a command before writing it into a doc, skill or agent.**
9. Run the `rules-reviewer` agent before a commit.

There is no changelog and no issue list yet (owner's decision, 2026-11-30).
RunItBack and runitback-labeler have more process than this; do not assume
their hooks or skills exist here.

## Not set up yet (as of 2026-12-03)

Signing in with Discord and sending labels ("Complete") are written but off:
`RECEIVER_URL` in `src/core/project.ts` is empty, so the public page still
asks for a typed handle and has no "Complete" button. The receiving program
has never been deployed, and nothing has been run against the real Discord,
GitHub or Cloudflare (only stand-ins). The `wrangler` commands in
`receiver/README.md` were not run. When it is turned on, the typed-handle
path stays only for a developer running the page without a receiving program.

The labelling screen works in both modes and saves: a downloaded file, a copy
kept in the browser, the handle, `mode`, `labelled_by`, and the refusals when
a file is opened (gold on YouTube among them). The YouTube-mode checks exist: the
low-quality warning, `youtube_quality`, stopping while the embedded player
shows another video, and a frame rate supplied by the link (`fps=`). The
checks before a file is sent exist ("Check file"). The deploy workflow
exists (`.github/workflows/deploy.yml`) and the site is public. The
published page was tried once by script (2026-12-02, headless Chrome 158, a
local video file); YouTube mode has not been tried there by script. The
owner used the published page by hand on 2026-12-03 (Brave 1.98.60, the
first 30 seconds of one video in each mode).
Conditions are in the README's status paragraph.
Nothing in the page can mark a
file gold; when that is added, it must refuse while any game has
`mode: "youtube"`. The page has no automated tests: it was checked by
driving it in headless Chrome with a throwaway script. The README lists the modes and
browsers not yet measured. Remove this section once these exist.
