# runitback-web-labeler

RunItBack's labeller for Super Smash Bros. Ultimate sets. It runs in the
browser, hosted on GitHub Pages from a public repo. A person watches a set and
marks time segments with scene classes; the tool writes one JSON label file
per video, which RunItBack imports as training data. It is specific to
RunItBack and Smash: the page may name both, and may have features only
RunItBack needs.

This file holds what to do and what not to do. Elsewhere:

- **How things work and what was tried:** `README.md`, `receiver/README.md`.
- **Why a rule exists and when it was decided:** `docs/DECISIONS.md`. Add an
  entry there when the owner decides something; add a line here only if it
  is a rule to follow.

## Rules

**What the code may contain**

- **No class or stage is written in the code.** The page may say "RunItBack",
  "Smash" and "set", but no class id, group-field id or stage name from
  RunItBack's schema appears in the source or the UI text. The classes,
  their keys, colours, definitions, example stills and the stages are read
  from the schema each time labelling starts, so a class added or renamed in
  RunItBack needs no change here. What a group is called on
  screen comes from the schema's `group_name`. Code that needs to know one
  class from another asks the owner first. The copied cases, `measure/` and
  docs may name them. Tests use the made-up schema in `test/fixtures/`, so
  they need no network and do not break when RunItBack's classes change.
  Two exceptions read the copy of RunItBack's own files: the import-case
  runner reads `schemas/runitback.json`, and one test reads `videos.json`.
- **RunItBack's schema is loaded by address, not bundled** (`SCHEMA_URL`), so
  a labeller never sees a schema address. A link may name another with
  `?schema=`; the first screen and the labelling screen then say the schema
  is not RunItBack's.
- **No video id is written in the code.** The videos not to label come from
  RunItBack's list (`VIDEOS_URL`), read each time labelling starts.
- **The tool's own keys are reserved.** A schema that gives a command key to
  a class or group field is refused with an error naming the key.
- **A schema is outside input.** Its Markdown and image paths are shown on the
  page, so they are sanitised: no script, no HTML passed through, images only
  from beside the schema file.
- **Format logic has no browser code in it.** Everything in `src/core`
  (loading, saving, the five edits, file comparison, the checks) runs in
  Node, so the cases test the same code the page uses.

**Label files**

- **Two modes, same keys and same file format:** YouTube (an embedded player;
  times are approximate) and a local video file (the goal is frame-exact
  times).
- **Never write "frame-exact", or a size for "approximate",** in a doc or on
  the page beyond what `measure/` has produced.
- **Videos are never hosted by us.**
- **Unknown fields survive load and save** at file, game and segment level.
- **Never re-round a number on load.** Only times this tool's own edits create
  are rounded, to 4 decimals.
- **Gold labels are never made in YouTube mode.** A gold file cannot be edited
  in YouTube mode, and a file cannot be marked gold while any of its games has
  `mode: "youtube"`.
- **Refuse rather than guess.** When a loaded file breaks the format (or its
  `role`, `format` or schema disagrees with what the user is doing), stop
  with an error that names the file and the rule. Do not pick a side or
  repair it silently.
- **A listed video is refused before the work,** and labelling does not start
  when the list cannot be loaded. A gold file is not stopped by the reasons
  `gold` or `benchmark`. The receiving program refuses a listed video again,
  and a video someone else already sent unless the owner reopened it (a file
  in `reopen/` of the submissions repo).

**People**

- **Each game records its mode and the handles of the people who edited it,**
  never an email, a real name or a Discord username: the files are public.
  With a receiving program, a labeller signs in with Discord before
  labelling and the handle is the code it makes from the Discord id; without
  one, the handle is a made-up name the person types. The exact fields (`mode`,
  `labelled_by`, `youtube_quality`, and `video_path` in a file this tool
  creates) are in the format's README, under "Written by the web labeller".
- **The Discord username is kept nowhere,** and Discord is never asked for an
  email address. The Discord id is kept privately, with each file sent, and
  never inside a label file.
- **The key that makes handles is never changed.** Changing it changes
  everyone's handle.
- **Secrets are set at Cloudflare** (the GitHub token, the two keys, the
  Discord server's id, the webhook address that tells the owner a file
  arrived) and never written in this repo or pasted into a chat.

**Outside places**

- **The page talks to four outside places only:** YouTube; the schema's host
  (`raw.githubusercontent.com`, or the host a link's `?schema=` names);
  Discord, in a small sign-in window; and the receiving program. No
  analytics, no tracking, no fonts or scripts from other hosts. Label files
  stay in the user's browser until the user saves them or sends them with
  "Complete".
- **The receiving program trusts nothing the page says.** Who a person is
  comes from Discord, and a file is checked again there with `src/core`.
- **The browser's storage keys start with `runitback-web-labeler:`.** The
  store is shared by every site on `ankitjk.github.io`.

**Claims and docs**

- **Rules are enforced in code, with a test,** not only written here.
  Examples: refusing gold in YouTube mode, keeping unknown fields, writing
  `mode` and `labelled_by`.
- **Measure before claiming.** Every figure in a doc carries its conditions
  (date, browser, mode, video, method) and says what was not measured. When
  the tool or method changes, mark old figures as measured under the old one.
  Hand-check a count before writing it down.
- **Don't claim what doesn't exist yet:** users, community labellers,
  reviewers, browser support that was not tested.
- **Run a command before writing it into a doc, skill or agent.**
- **Never commit** videos, extracted frames, screen captures or credentials.
  Personal context about the owner goes in the gitignored `CLAUDE.local.md`,
  never in a committed file. The README is written for an outside reader.

## The label format belongs to RunItBack

RunItBack is public (`github.com/ankitjk/RunItBack`). On the owner's machine
it is at `~/Projects/RunItBack`. This repo's own folder on that machine is
still named `web-labeler`, its name until 2026-12-02.

| What | Path in RunItBack |
|---|---|
| Format and edit rules | `label_format/README.md` |
| Shared test cases | `label_format/cases/` |
| Schema, example stills, list of videos not to label | `label_format/schemas/` |
| The agreed plan | `docs/DEVELOPMENT.md`, "Community labelling: a web labeller" |
| Reference experience (keys, editing) | `tools/scene_labeler.py` |

- **Never edit the RunItBack repo from here.**
- `test/label_format/` is a **copy**, made by `npm run sync-cases`.
  `SOURCE.json` there records the RunItBack commit and a checksum of each
  file, and a test fails when the copy no longer matches. Never change the
  copy by hand.
- Every edit, round-trip and import case must pass
  (`test/label_format.test.ts`). The import cases run against
  `src/core/importCheck.ts`.
- If a case looks wrong, or the format needs a change, message the RunItBack
  session (find it with ListAgents). Do not work around it here.

## Asking the owner to confirm something visual

Say exactly what each mark on the page means and what precision matters. Check
the page shows the right frame and colours before sending it.

## Running things

Node 24 or newer (the tests workflow runs on Node 24). Install once with `npm install`.

| Command | Does |
|---|---|
| `npm run dev` | Serves the page locally and reloads it when a file is saved |
| `npm run check` | Type check, twice: the whole project, then `src/core` alone without the browser's types, so browser code in the format logic fails |
| `npm test` | The tests (Vitest), including the shared cases and the receiving program |
| `npm run test:page` | The tests of the page itself (Playwright, in `e2e/`): a real browser, with stand-ins for YouTube, the schema, the video list and the receiving program. Once per machine first: `npx playwright install chromium` |
| `npm run build` | Builds the site into `dist/` |
| `python3 scripts/check_secrets.py` | Scans every tracked file for keys and files that are never committed |
| `npm run sync-cases` | Copies the shared files again from `~/Projects/RunItBack` at its `main` |
| `npm run check-cases` | Checks the copy against its checksums, and says if RunItBack has newer files |

Once per clone, turn on the commit hook that runs the scan on staged files:
`git config core.hooksPath scripts/hooks`. Use
`git commit --no-verify` only for a confirmed false alarm.

Where things are, when the name does not say:

| Path | Holds |
|---|---|
| `src/core/` | All logic that is not the page: the format, the edits (`session.ts`: every key press is one function), the checks, the kept copy. No browser code |
| `src/core/project.ts` | The addresses and ids the page is built with: the schema, the video list, the Discord client id, `RECEIVER_URL` |
| `src/ui/` | The page (Preact). `Guide.tsx` is the "How to label" text: keep it true when a key or a screen changes |
| `receiver/` | The receiving program, a Cloudflare Worker. Not part of the built site; it imports `src/core` |
| `e2e/` | The page tests. `page.ts` holds the stand-ins; a request to anywhere else fails the test |
| `measure/` | The timing measurement. Not part of the built site |

A page with no receiving program's address asks for a typed handle and has no
sign-in or sending. That is the page under `npm run dev`, and a build made
with `VITE_RECEIVER_URL=` set to nothing; the published build uses
`RECEIVER_URL`.

## Workflow for every change

1. **Commit, push and create a GitHub repo only when the owner asks.**
2. **Every change goes through a pull request** into `main`, which is
   protected: its `tests` check must pass. The owner merges; never merge one
   yourself.
3. **Never rewrite history to hide a mistake.** Fix it in a new commit.
4. **Tests run on every pull request** and need nothing outside this repo: no
   video, no network, no RunItBack checkout. A test that reads a file from
   the owner's machine passes locally and fails on GitHub. Do not write a
   test count into the README.
5. **After the owner says a pull request is merged:** pull `main`, check that git sees the
   branch as merged, then delete it locally and on GitHub. Never delete an
   unmerged branch without asking.
6. **Pushing publishes, and merging publishes the site.** Every push to
   `main` is built and put on GitHub Pages by the `deploy` workflow, which
   repeats the steps of `tests` (change both files together). The repo is
   public, so an image taken from a video needs the owner's approval before
   a push, and binary files go in their own pull request, apart from code.
7. **A copied or generated file has a check that the tests run.**
8. Run the `rules-reviewer` agent before a commit.

There is no changelog and no issue list. RunItBack and runitback-labeler have
more process than this; do not assume their hooks or skills exist here.
