# Decisions

Why the project is the way it is, and when each thing was decided. The rules
that follow from these are in `CLAUDE.md`; how each feature works is in the
README. This file is the record, newest first. Add an entry when the owner
decides something.

All decisions are the owner's unless an entry says otherwise. Some of the
reasons were given in conversation and are written down nowhere else; the
rest can be checked against the README and the git history.

## 2026-12-04

- **The owner is told in Discord when a file is received.** The owner asked
  to be informed and chose Discord over an email from GitHub. The receiving
  program posts one message to a private channel through a webhook (an
  address Discord gives for one channel), after the file is stored. The
  message holds the video, the counts and the sender's handle, never the
  Discord id: a channel would be one more place for the id, and it is not
  put there. The address is a secret set at Cloudflare and is
  optional. Claude's choices: a message that cannot be posted is dropped
  and the labeller is still told the file was received, since it was; and
  the key scan refuses a webhook address in a commit.

## 2026-12-03

- **The guide may name screens of the game.** It says the next game can be
  started "on the Stage select or Character select screen", in the owner's
  words. The rules review flagged it: "Stage" is also the name of a
  per-game value in RunItBack's schema, and the schema's own text lists
  those screens under one of its classes. The owner kept the words: they
  name screens in the game, not a class, a value or a stage, and nothing
  in the code depends on them. Class ids, value ids and stage names stay
  out of the page's own text.
- **The next game may be started anywhere in the break between two games.**
  The owner's call: G does not have to be pressed at the exact moment the
  next game starts, and the guide says so. The format only asks that games
  follow one another without a gap or an overlap.
- **The page has automated tests, with Playwright.** The owner asked for
  them and asked whether Playwright would help; choosing it, and replacing
  YouTube's player with a stand-in so the tests need no network and no
  video, is Claude's choice. The cost is that they test the page, not
  YouTube: a change on YouTube's side still needs a check by hand. The
  tests build the site with `VITE_RECEIVER_URL` set to a made-up address,
  into `dist-page-tests/`; the published site is built apart from that,
  into `dist/`, and neither workflow sets the variable itself.
- **The stage and both characters are required on every labelled game.**
  Decided by the owner in RunItBack's session and passed on by it. This
  session built it on that word and committed it only after the owner
  confirmed it here. The page refuses to
  send, the receiving program and RunItBack's import refuse the file, and
  saving work in progress is never blocked. The schema says which values
  are required (`required: true`), so the code names none. The stage gains
  an "Other" value so a labeller is never made to pick a wrong one. This
  replaces the reminder, decided earlier the same day, for required values.
- **Characters are to be recorded as player 1's and player 2's, as a record
  of coverage only.** The owner does not plan to use them except to see which
  characters have labelled games, so as to choose what to label next.
  Doubles sets do not count. Passed on to RunItBack, which owns the schema.
- **The guide asks labellers to reach out on Discord** with questions or
  feedback, in the owner's words. It gives no username: the owner is still
  holding off on publishing one.
- **The characters of each game are to be recorded.** The owner wants to
  count games and labels by character and by stage, to know what to label
  next. They belong in RunItBack's schema as values set once for a game,
  like the stage, so RunItBack's session was asked for them; nothing about
  characters is written in this repo's code. That they fit the schema's
  existing group fields, with no change to the label format, is Claude's
  reading, put to RunItBack to confirm.
- **A value still at the schema's default gets a reminder, not a refusal.**
  The owner kept forgetting the stage and asked for a reminder or for it to
  be more prominent. Reading "still the default" as "probably not set", and
  only reminding because the default can be the right answer, is Claude's
  choice.
- **Explanations open in a window over the page.** The owner found them
  small in the side column. Earlier the same day they were moved from the
  bottom of the class list to directly under the clicked class.
- **The labelling screen does not show the labeller's code.** The owner saw
  no need for it there. It stays on the first screen and in the "Complete"
  window.
- **The Discord server is invite-only, and a labeller is told only that they
  must be a member.** The owner held off publishing a contact name on the
  page. Claude suggested another way to gate it, an open server with a
  "labeller" role that the receiving program checks; it was not decided and
  is not built.
- **Sign-in is on.** The owner deployed the receiving program and gave its
  address to be set in the page. It was switched on before a real sign-in
  had been tried. That order is Claude's recommendation: nobody else was
  known to be using the site, and it can be switched off again with one
  line.
- **`CLAUDE.md` holds rules only; reasons and dates live here.** The owner
  asked for `CLAUDE.md` to be slimmed, saying it is for conventions and was
  becoming a record of design decisions. Keeping the reasons in this file,
  and not only in the git history, is Claude's recommendation from when the
  owner asked which was better.
- **Videos RunItBack lists are refused before the work.** Gold videos, videos
  already labelled, and videos RunItBack is measured on. Reason for the last:
  stock-loss detection uses the scene classifier's prediction, so training on
  a benchmark set would inflate the benchmark. The list is RunItBack's and is
  published beside its schema.
  - When the list cannot be loaded, labelling does not start. Otherwise
    someone could spend an hour on a video that is then refused.
  - When signed in, the page also asks the receiving program, which knows
    that someone else has already sent labels for a video. Sending your own
    video again stays allowed.
  - The owner opens a video for a second labeller by adding
    `reopen/<video id>` to the private submissions repo. Reason: to measure
    agreement between two labellers on purpose.
  - A gold file is not stopped by "gold" or "benchmark", since that is how
    gold is made. This was told to the owner, who did not object; they did
    not state it as a decision.
  - Not built: catching two people who start the same video at once. The
    owner knows and has not asked for it.
- **The handle is an anonymous code, not the Discord username.** The owner
  first chose the username, then changed to a code made from the Discord id
  with a secret key. Reason: label files are public and permanent, and a
  username can be a real name. The username is kept nowhere. The Discord id
  is kept privately so the owner knows who sent what.
- **A file must carry the sender's own code to be accepted.** Proposed by
  Claude and not objected to. Reason: it is the one handle in a file that a
  Discord sign-in stands behind.
- **Sign in with Discord before labelling,** not only before sending. Only
  members of the owner's Discord server may label.
- **Finished labels are sent from the page** to a receiving program on
  Cloudflare's free tier, which stores them in a private GitHub repo.
  Storage was chosen over email: nothing is lost in an inbox, and RunItBack
  can read files from a repo.
- **The page may talk to four outside places,** up from two: Discord and the
  receiving program were added for the above.
- **Sign-in uses the authorization code flow with PKCE and no client
  secret.** Chosen by Claude after reading Discord's documentation on
  2026-12-03, which then advised against the simpler implicit flow.
- **The page keeps one kept copy per video.** Starting another video leaves
  the others in the Continue list. A version that cleared the others was
  built and dropped the same day at the owner's request.
- **The first screen is for a non-technical labeller.** One click to continue
  a video; the whole YouTube address required, not an id; opening a label
  file and labelling from a video file are under "Advanced".
- **The link's frame rate and the video's title are remembered beside the
  kept copy,** never in the label file. Reason for the rate: YouTube's player
  does not report one and the format records none for YouTube mode, so a
  copy could otherwise only be continued through the same link.
- **Local-file mode is hidden, not removed.** Gold labels can only be made in
  it.
- **The page is named "RunItBack Labeler"** and has its icon.

## 2026-12-02

- **The labeller is specific to RunItBack and Smash.** Until then it was
  built as a general-purpose tool, and the commits up to pull request 8
  follow that rule. RunItBack's desktop tool could become a general-purpose
  labeller one day: a possibility the owner is considering, not a plan, and
  that repo's work.
- **The classes still come from RunItBack's schema,** read each time
  labelling starts, so a class added or renamed there needs no change here.
- **The repo was renamed** from `web-labeler` to `runitback-web-labeler`
  (briefly `smash-labeler` the same day, which is recorded only in conversation). The browser's storage keys were renamed with
  it. The owner's folder kept the old name.
- **The site is public** on GitHub Pages, deployed by a workflow on every
  merge to `main`.

## 2026-12-01

- **The video's frame rate comes from the link** (`fps=`), which RunItBack
  hands out. Reason: YouTube's player does not report it, and a labeller
  cannot be expected to know it.
- **YouTube's frame rate is not saved in the label file.** (The stream
  quality, `youtube_quality`, is: that field is dated 2026-11-30 in the
  format's README.) The rate from the link and the rate not being saved
  were both built on this day and merged on 2026-12-02; the day each was
  decided was not recorded.
- **`main` is protected:** every change goes through a pull request whose
  `tests` check passed. No approving review is required, since a sole owner
  cannot approve their own pull request.

## 2026-11-30

- **The schema is loaded by URL,** not bundled. RunItBack's schema and
  example stills stay in RunItBack's repo.
- **Stack:** Vite, TypeScript, Preact, tests with Vitest, deployed to GitHub
  Pages by a GitHub Action.
- **No changelog and no issue list.**
- **Each game records its mode and the handles of the people who edited
  it,** never an email or a real name (dated 2026-11-30 in the format's
  README, with `youtube_quality`).

## From the original brief (date not recorded)

- Two modes, YouTube and a local file, with the same keys and file format.
- Videos are never hosted by the project.
- Unknown fields survive load and save.
- Gold labels are never made in YouTube mode.
- The label format belongs to RunItBack, and this repo never edits it.
