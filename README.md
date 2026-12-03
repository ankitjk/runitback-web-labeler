# runitback-web-labeler

The labeller for [RunItBack](https://github.com/ankitjk/RunItBack), which
analyses Super Smash Bros. Ultimate sets. It runs in the browser: you watch a
set and mark what is happening on screen, game by game, and the tool writes
one JSON label file per video. RunItBack uses these files to train its scene
classifier.

Until 2026-12-02 this was built as a general-purpose labelling tool. It is
now specific to RunItBack. The classes and stages are still read from
RunItBack's schema file each time labelling starts, not written in this
code.

**Status: in progress.** You sign in with Discord (members of RunItBack's
Discord server only), open a video, label it, save the labels as a file or
send them to RunItBack, and open a file again. The trials described in
this paragraph were made before signing in was required (it has been since
2026-12-03), so they say nothing about the sign-in; that is under "Signing
in and sending labels". **The site is public** at
<https://ankitjk.github.io/runitback-web-labeler/> (since 2026-12-02): the
`deploy` workflow publishes every merge to `main` there. Built so far: the labelling
screen (a custom player over YouTube's embedded player or over a video file
from your disk, the keys, the segment strips and list), saving (below), the
label-file logic tested against the shared cases, and a timing measurement
(`measure/`), the checks for YouTube mode and the checks before a file is
sent (both below). Most of what is said here was tried in headless Chrome,
driven by a script. The public address was tried that way once (2026-12-02, headless Chrome 158
on macOS, with a video file from disk): it loaded RunItBack's classes and example images and
contacted only its own host and `raw.githubusercontent.com`. YouTube mode has
not been tried by script at the public address. One person, the owner, has
used the page by hand, at the public address (2026-12-03, Brave 1.98.60 on
macOS): the first 30 seconds of one video in each mode, saved to a file. The three
boundaries marked (two from a local file, one on YouTube at 720p) have the
same stored times as RunItBack's existing labels for that video. That is
three boundaries, not a measurement, and it does not show which frame was
on screen. Nobody has labelled a whole game with it, and no one else is
known to have used it. The page itself has automated tests since 2026-12-03 (`e2e/`, run by
`npm run test:page`): a real browser clicks and types through the first
screen, the keys, the explanations, each game's values and sending. In
them YouTube's player, RunItBack's schema and list, and the receiving
program are stand-ins, so they show what the page does and not what
YouTube does; a Discord sign-in is never made. They run in one browser,
Chromium, at one window size. Not in them: a local video file, opening
a label file, a pending sign-in, and the cut, move and delete keys. Nothing in the page can mark a file gold yet.

## Saving

- **Download current labels** (or Ctrl+S; named "Save file" until
  2026-12-03) downloads the labels as `<video id>.json`. A web
  page cannot write to your disk on its own, so the browser downloads the
  file each time, and the page cannot tell whether a download arrived. The
  file must keep its name; if the browser gave a repeat download another
  name, rename it.
- After every change a copy is also kept in the browser's own storage, on
  your computer. The first screen lists every video with a kept copy under
  "Continue where you left off": one click on **Continue** opens that video
  on YouTube with its labels, and **Download current labels** saves them as a file.
  A row shows the video's title once the video has been open on YouTube
  with labels kept: YouTube's player gives the title, through a call that
  is not in YouTube's documentation, so a row falls back to the video's
  address when there is none. The title is kept beside the copy in the
  browser and is not written into the label file. Adding a title does not
  count as a change: the copy keeps the time of its last change, and a copy
  the session was not opened from is never touched. Tried once in headless
  Chrome 158 on macOS (2026-12-03, built page served locally, video
  `XUkRx6CpL04`): the kept record held the title, the label file inside it
  had none, and the row showed the title over the address. Not tried by
  hand, in a normal browser, or with a player that lacks that call.
  A copy made from a downloaded video, or a gold one, asks for the video
  file instead. Clearing the
  browser's data removes it, so the downloaded file is the one that counts.
  A second tab on the same video stops keeping a copy and says so.
- **Continuing.** When labels are opened, from the kept copy or from a label
  file, the video starts paused where their first unlabelled part starts
  (unless that is the start of the video). **Next unlabelled** (or Shift+→)
  jumps to where the next unlabelled part starts; when none starts after
  the playhead it goes back to the first. From inside an unlabelled part
  the first press goes to that part's start, so the hole a deleted label
  leaves is reached first (that rule was tried once, with a local file,
  not on YouTube). It changes no label, and it is
  refused while a label is open or a mark is set. A part shorter than half
  a frame is not counted. Tried on the built page in headless Chrome 158 on
  macOS (2026-12-03, a link with `fps=60`, video `XUkRx6CpL04`, labels that
  stop at 30.8167 s, which is frame 1849; a handful of runs). A local file
  opened on frame 1849 each time. YouTube's player opened on frame 1849 in
  some runs and 1848 in others; the stream's quality in those runs was not
  recorded. YouTube's player starts playing when it is moved before it has
  played, so the page pauses it again for the first 4 seconds, or until a
  key or click; it stayed paused for 6 seconds untouched in the five runs
  where that was watched. With a made-up file of two games whose labels
  stop at 210 s in the second, both modes opened on that frame in game 2
  (a local file once, YouTube twice). By hand, the owner reports that
  continuing from the kept copy works in both modes (2026-12-03, Brave
  1.98.60 on macOS, at the public address). The jump key and button were not tried by
  hand.
- **Clear** on the first screen forgets everything the page keeps in the
  browser, after asking: every kept copy of labels, for every video, and
  your Discord sign-in (or your typed handle). It says how many of the copies were never saved to a file.
  Label files you downloaded are not touched, and nothing another site on
  the same host keeps is removed. The page then starts again; a video named
  by the link stays. Another tab that is labelling stops keeping a copy
  from then on. Tried once on the built page in headless Chrome 158 on
  macOS (2026-12-03, one kept copy); not tried by hand.
- **Download the kept copy** on the first screen saves that copy's labels
  as a label file, without opening or checking them. It is the way to get
  labels out when the copy can no longer be opened, for example after a
  class was renamed in RunItBack's schema. The file can be corrected in a
  text editor and opened again with "Open a label file" under "Advanced". If the copy is too
  damaged to find the labels in it, the stored text is saved untouched, and
  it is not a label file until it is repaired by hand.
- You choose a handle on the first screen. It is written on every group you
  edit, with whether you labelled on YouTube or on a local file. Label files
  are public, so use a made-up name; an email address is refused. That is
  the page as a developer runs it. On the public page you sign in instead
  and the handle is a code made for you: see "Signing in and sending
  labels".
- A label file is refused, with the reason, when it is for another video,
  uses a class the schema does not have, holds an email address as a handle,
  is a gold file opened on the YouTube player, or states a video length more
  than a second from this video's. On a local file it is also refused when
  it states a different picture size, or a different frame rate than the one
  measured from your copy. The YouTube player reports neither, so on YouTube
  the size is not checked, and the frame rate only when the link
  gives one or one is remembered with the kept copy being continued.
- On a local file, when the browser cannot measure the frame rate, you must
  choose it before the first label. On YouTube it is a setting you choose,
  shown with a warning, and it is not written into the file.

## Signing in and sending labels

**On since the receiving program's address was set in
`src/core/project.ts` (2026-12-03), and tried once by the owner.** The
public page asks for a Discord sign-in. It was tested with stand-ins (the
run described below). On the deployed program, five made-up requests were
checked from a terminal on 2026-12-03: the browser's pre-check from the
page's address was allowed; a sign-in with a made-up code was refused as
"Discord did not accept the sign-in", which shows every setting is present
and Discord answered, not that each is right; a sign-in for another page
address, and a check and a send with a made-up pass, were each refused. The
same day, in headless Chrome 158 on macOS, a build of the page served on the
developer's machine (not the public address) showed only the sign-in section
and the labels kept in the browser with their download buttons, and the
button opened Discord's login window. **The owner then signed in and sent one
file for real** (2026-12-03; the browser was not recorded; from the public
address, since the receiving program answers no other page): a YouTube-mode
file with one label reached the private repo at
`submissions/<video>/<time>-<Discord id>/<video>.json`. The file carried the
code as its only handle, and neither the Discord id nor a name; the commit
message gave the Discord id and the code. So the sign-in without a client
secret, the server's id, the GitHub token and the redirect all work. That is
one sign-in by one member. The file was a test and was then deleted from
the private repo at the owner's request (it remains in that repo's
history). Not tried by a person: someone who is not a member, a second
labeller, the `reopen/` folder, a pass running out, sending the same video
again, or any refusal.

- **Without a sign-in nothing can be labelled,** and that includes the owner
  labelling gold from a video file. Labels already kept in the browser can
  still be downloaded without signing in.
- **It depends on two services.** If Discord or the receiving program cannot
  be reached, nobody new can sign in. Someone already signed in cannot start
  or continue a video either, except a gold file, because the page asks the
  receiving program first; they can still download. The receiving program runs on
  Cloudflare's free allowance, which is limited per day.
- **A person who is not in the Discord server** is told they need to be a
  member and cannot go on. The server is invite-only, and the page does not
  say how to get an invite. (The refusal's wording in this repo takes effect
  when the receiving program is next deployed; until then the deployed one
  still ends "Join the server, then sign in again".)

- **Sign in with Discord first.** The first screen starts with one button. Only a member of RunItBack's Discord server can sign in or send
  labels (the receiving program checks; the page alone could be worked
  around, which gets as far as labelling but not sending).
- **Your handle is a code, not your name.** Label files are public, so
  nothing that identifies you is written into them. Your labels carry a
  code such as `rib-4k7q2m9xab`, made from your Discord account with a key
  only the receiving program holds. It is the same every time you sign in.
  Only RunItBack can match it to your account: the code and your Discord id
  sit together in its private record of what was sent, and nowhere public.
  Your Discord
  username is not kept anywhere. Your Discord id is kept, privately, with
  each file you send, so RunItBack knows who sent it. Your email address is
  not asked for. The page says all this before you sign in.
- **The sign-in happens in a small window** and is remembered in the browser
  for 7 days. The page never holds a Discord token: a separate small program,
  the receiving program ([receiver/](receiver/README.md)), checks the sign-in
  with Discord and gives the page a pass.
- **Complete** on the labelling screen sends the labels. It refuses while a
  label is open or while RunItBack's import would refuse the file, shows how
  much of each game is unlabelled, and says "received" only when the
  receiving program answers that it stored the file. Received is not the
  same as used: RunItBack compares the labels with its own copy of the
  video before using them, which the receiving program cannot do, and the
  page says so. Each send is kept; nothing is replaced. Saving to a file still
  works as before. Labels only
  count as yours, and can only be sent, once at least one game carries your
  code: labels made before you signed in, or opened from someone else's
  file, need any change made while signed in first.
- **The receiving program checks everything again** and stores an accepted
  file in a private repo under the sender's Discord id. What it refuses and
  its known limits are in its README.

## The guide on the page

**How to label**, on the first screen and at the top of the labelling
screen, opens a short guide written for someone who has never labelled
anything: what the job is, which keys do it, how to fix a mistake and how
to finish. It ends by asking the reader to reach out on Discord with
questions or feedback, and names no one to reach; that line was added
after the trial below. It opens by itself the first time a video is opened in a
browser. It names no class: what each class means opens from the class
list, from RunItBack's schema. Tried once in headless Chrome 158 on macOS
(2026-12-03, a build without sign-in served locally, YouTube mode, video
`jNQXAC9IVRw`): it opened from both buttons, opened by itself the first
time and not the second, closed with Esc and with its button, and a class
key pressed while it was open made no label. Its steps were then followed
by script, with the video paused throughout, in the same conditions: the
first key, the next key, E, a wrong class changed, a wrong start moved,
Ctrl+Z, Next unlabelled, and G followed by a key each did what the guide
says. Not followed: its steps while the video is playing. Nobody has read it as a newcomer yet.

Two things changed with it, tried in the same run:

- **An explanation opened where it was asked for:** directly under the
  clicked class, or under the heading for "How to choose". Since then they
  open in a window over the page; see "What is set once for each game, and
  the explanations" below.
- **On YouTube, an arrow key no longer starts the video** when it has not
  been played yet. YouTube's player starts playing when it is moved before
  its first play; the page checks five times a second and pauses it again
  once the player reports that it is playing. In the one run, the video was
  still on its first frame two seconds after one arrow press, where before
  the fix it was two seconds in and playing. The very first arrow press may
  not move the frame shown, and a player that takes more than 5 seconds to
  start is not caught.

## What is set once for each game, and the explanations

Changed on 2026-12-03, after the owner found the stage easy to forget and
the explanations small in the side column:

- **What the schema sets once for each game has its own panel,** at the top
  of the right column, under "Game 1 of 3". RunItBack's schema has
  three such values: the stage and each player's character. One that still has the schema's default, which
  is what a new game starts with, is outlined, with a line under it
  ("Remember to set the stage of this game.", or "Remember to set these
  for this game." when there are several). "Complete" lists them for
  every game before sending. For a value the schema does not require, this
  reminds and refuses nothing: the default can be the right answer.
- **A value the schema marks as required must be set before sending.**
  Decided on 2026-12-03, after the reminder was built, and switched on by
  RunItBack's schema, which requires the stage and both characters since
  its commit `e38a0e8` (2026-12-03). In a game that has at
  least one label, a required value still at its default stops "Complete":
  the window names the game and the value and offers no "Send". The
  receiving program refuses the same file. "Download current labels" and the copy kept in
  the browser are never stopped, so work in progress is not blocked. A
  value that is not required keeps the reminder. The check is the page's
  copy of RunItBack's import check, which gains two reasons:
  `required_field_not_set`, and `field_value_not_in_schema` for a value
  the schema does not list.
- **A long list of values can be narrowed by typing.** A value with more
  than 12 choices opens with a box to type in; names that start with what
  was typed come first, and once something is typed Enter takes the first. This is for the
  characters of each game, which the owner wants recorded so games can be
  counted by character. RunItBack's schema has them since its commit
  `e38a0e8` (2026-12-03): 87 choices for each player, "Unknown" among
  them.
- **When the right column is too short for everything, the list of keys
  gives way first** and scrolls, so the classes stay readable with three
  values in the panel.
- **An explanation opens in a window over the page:** a class's definition
  and pictures, or "How to choose". The video is paused when it opens, and no key
  labels behind it.
- **"How to label" is an outlined button** on both screens.
- **The labelling screen no longer shows the labeller's code.** It is on
  the first screen, and in the "Complete" window before sending.
- **The top bar names the video by its title,** where it used to show the
  video's id: the title YouTube's player gives, or the one kept with a
  video that is continued. A local video file has no title, so its id
  still shows. On a page that can send,
  "Complete" is the highlighted button; where it cannot, the download
  button is.

Tried once in headless Chrome 158 on macOS (2026-12-03, a build served
locally with a stand-in for the receiving program and a made-up sign-in,
YouTube mode, video `jNQXAC9IVRw`): the panel and its reminder showed for
a new game and the reminder went when the stage was set; a class and "How
to choose" each opened in a window, a class key pressed behind it made no
label, and Esc and Close closed it; "Complete" listed the game whose stage
was not set. The long list was tried with a made-up schema of 81 values
(`?schema=`): the box took the keyboard, typing narrowed the list, Enter
set the first, and Esc closed it. The schema in RunItBack's pull request
(its branch `character-fields`, read with `?schema=` on 2026-12-03, not
merged then) was tried the same way: it loaded, the panel showed the stage
and both characters, and typing found one of its 87 values. With that schema, in a
window of 1700 by 1013 pixels, 12 of the 14 classes showed without
scrolling. The refusal was tried once more in the same conditions, with
that branch's schema put in place of the published one inside the test
browser: with one label and nothing set, "Complete" listed the stage and
both characters for game 1 and offered no "Send", while "Save file" (the button's name then) still
started a download; with all three set, "Send" was offered. RunItBack's
seven new import cases were run against this repo's check from that
branch on the same day and passed; they are in the copy here since the sync to `e38a0e8`. After RunItBack
merged, on 2026-12-03, the same script was run once more against RunItBack's published
schema, with a local build of this repo's `main` and nothing put in its
place, and gave the same results. Not tried there: a real send, the
receiving program's refusal other than in its tests, and the published
page itself, which needs a real sign-in to label. Not
tried: any of it by a person, and a smaller window.

## Videos that are not to be labelled

This applies to everyone, signed in or not.

- **RunItBack publishes a list** of videos that must not be labelled as
  training data, beside its schema: videos kept for testing its models
  (gold), videos already labelled, and videos its detection is measured on.
  The page reads the list each time labelling starts and refuses a listed
  video before the work, with RunItBack's own sentence for the reason.
- **If the list cannot be loaded, labelling does not start.** The list is
  what says a video is free.
- **A gold file is not stopped** by "kept for testing" or "measured on":
  that is how gold labels are made, under "Advanced" with the video file.
- **A kept copy of a listed video cannot be continued** either. That happens
  when a video is put on the list after you started it, for example once
  your own labels for it are imported. The labels stay in the browser, and
  "Download current labels" still saves them; the page says so when it refuses.
- **The list is read under any schema,** including one a link names with
  `?schema=`.
- **When you are signed in,** the page also asks the receiving program, which
  knows what the list does not: that someone else has already sent labels
  for the video. That is refused too, until the owner opens the video for
  a second labeller. Sending your own video again is always allowed. The
  receiving program makes both checks again when a file arrives.
- **Not caught:** two people who start the same video at the same time. The
  second is told when they send.

Tried in headless Chrome 158 on macOS (2026-12-03, built pages served
locally, YouTube mode). Against RunItBack's published list as it was that
day: `XUkRx6CpL04` (already labelled), `g5T1i-l9rrY` (gold) and
`7oPdiBsgSG0` (benchmark) were each refused with the list's sentence, and
`jNQXAC9IVRw`, which is not on it, started. With the feature build, a
made-up list and a stand-in receiving program: a listed video refused, a
video someone else had sent refused, and the same video started once it was
reopened. Not tried: by hand, a local file, a gold file, a kept copy of a
listed video, or the list failing to load. The page's part of this has no
automated test; the list reading and the receiving program do.

Tried on a built page in headless Chrome 158 on macOS (the run described is
the last one, made after the handle became a code; 2026-12-03,
video `XUkRx6CpL04`, a local video file), with a stand-in receiving program
on the same machine running the real code, and Discord and GitHub played by
the script: a non-member refused, a refusal at Discord, a member signed in,
the code written as the handle, a file received and stored with the same
text as the kept copy, a pass that is not valid refused, and signing out.
**Not tried in that run:** the real Discord, GitHub or Cloudflare, a normal
browser, or a person.

## Plan

- Two ways to watch the video, with the same keys and the same label file:
  an embedded YouTube player, or a video file you open from your own disk.
  Videos are never uploaded or hosted by this project.
- The first screen is written for someone who has not used the tool: continue
  a video already started, or paste a video's YouTube address and start. The
  address must be the whole one from the browser's address bar; a video id on
  its own is refused with a message that shows the address it stands for.
  Opening a label file from disk and labelling from a video file are under
  "Advanced", which is closed until you open it, and opens by itself when
  the labels chosen were made from a local file or are gold. Tried in headless
  Chrome 158 on macOS (2026-12-03, built page served locally, video
  `XUkRx6CpL04`): a fresh browser; the messages for an id, a wrong address
  and a missing handle; a link `?v=<id>&fps=60` filling in the whole
  address; Continue on YouTube after coming back without the link; a
  locally made copy; an unreadable copy; and a label file chosen under
  "Advanced". Not tried by hand.
- The label file follows "label format 1", defined in
  [RunItBack](https://github.com/ankitjk/RunItBack/tree/main/label_format)
  together with test cases every tool must pass.
- Built with Vite, TypeScript and Preact, hosted on GitHub Pages.

## Before a file is sent

**Check file** lists what RunItBack's import would refuse in the labels as
they are now, and the download says when there is something on that list. The code
behind it is a port of RunItBack's own checks (`tools/import_labels.py`
there), tested against the same shared cases.

Most of those checks already happen earlier: a file with an unknown class,
an email address as a handle, another format, or a gold file with a game
labelled on YouTube is refused when it is opened. What Check file can still
find is overlapping segments (older files have them) and a missing frame
rate, picture size or length. For a gold file it also lists the games that
would count as gold. The role and the file name are taken from the file
itself, so the page cannot find a mismatch in those.

RunItBack's import also compares the frame rate, picture size and length
with its own copy of the video. The page does not have that copy, so it
cannot make those three checks. Tried once, on the built page in headless
Chrome on 2026-12-02, with a file holding an overlap and no frame rate.

## YouTube mode

- **Low-quality streams.** YouTube chooses the stream, and the page cannot.
  When the player reports a stream below 720p, the page shows a warning, and
  at 50 to 60 frames per second the arrow keys move two frames at a time
  and marks land on every second frame (see the second run under "Timing
  measurement"; only a 360p stream was measured).
- **`youtube_quality`.** Each group in which you make or move a time on
  YouTube records the lowest quality the player reported since your previous
  change, up to that edit. The page reads the quality about 60 times a
  second while it is open.
- **Another video.** The embedded player is able to show another video than
  the one it was given (its "More videos" panel is one way that might
  happen). The page checks which video the player reports.
  If it is not yours, or the player does not say, every key, control and
  change is refused, your video is asked for again, and labelling goes on
  only once the player reports your video paused on the frame you were on.
  An open label or mark is dropped, and the page says so. The page cannot
  stop the click itself. Tried once, in headless Chrome 158 on 2026-12-01,
  by telling the player from a script to load another video. A real click on
  the "More videos" panel, tried by the owner (2026-12-03, Brave 1.98.60 on
  macOS, at the public address), opened the other video on YouTube in a new tab and did not appear
  to change the video in the page's player. So the player was not seen to
  move to another video from that panel, and the click did not put the
  check above to work: it is still tried by script only. The page sets the player's `rel=0`, which YouTube documents as
  keeping the panel to videos from the same channel; that was not checked.
- **Frame rate.** YouTube's player does not report it. RunItBack can put it
  in the link it hands out: `?v=<video>&fps=60` (`v` may be the video's id
  or its address). It is then fixed. The rate is about the video the link
  names. On YouTube it is remembered beside the copy kept in the browser
  (not in the label file), so the copy can be continued later without the
  link; the page then says the rate is remembered, not given by the link.
  It is used only when that copy is continued on YouTube: a video file is
  measured, and a new file or an opened label file starts without it. A
  link that gives the rate again replaces it, and Clear forgets it. Tried
  once (the run described under "Plan"): labels made through a link with
  `fps=60` were continued through the plain address at 60.
  Only common rates are taken (24, 25, 30, 50, 60, 120 and the 23.976,
  29.97 and 59.94 family); anything else is refused.
  Without it, it is a setting that starts at 60 with a warning. On a local
  file the rate is measured, and a copy that disagrees with the link's rate
  is refused.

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

A second run, 2026-12-01 06:00 UTC: headless Chrome 158 on macOS, the same
video, a 400x225 player, the stream reported as `medium` (360p) throughout.
445 samples, 83 dropped because several frames of the local copy matched
equally well. Of the 190 kept samples taken while paused (65 after a seek,
125 after a step), every one showed an even-numbered frame of the 60 fps
video. A step of 1/60 s advanced the picture by 0 frames (15 times) or 2
frames (12 times); steps of 1/30 s always advanced it 2 frames (37 of 37).
So that stream showed 30 pictures a second. This is the only measurement
behind the two-frame steps on low-quality streams.

Not measured: other browsers, other videos, streams at 480p and 720p, and a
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
npx playwright install chromium   # once: the browser the page tests run in
npm run test:page                 # the page itself, in that browser
npm run build    # build the site into dist/
```

To try the page, open <https://ankitjk.github.io/runitback-web-labeler/>, or
start `npm run dev` and open the address it prints. A page served by
`npm run dev` asks for a typed handle and has no sign-in or "Complete": the
deployed receiving program answers only the public page. To build a page
without sign-in, set `VITE_RECEIVER_URL=` (to nothing) for the build. When
you start labelling it loads RunItBack's schema from
`https://raw.githubusercontent.com/ankitjk/RunItBack/main/label_format/schemas/runitback.json`
(tried once, on the built page in headless Chrome 158, 2026-12-02: the
classes, the stage field and the example stills loaded).

To try it against another schema, name it in the address. The made-up one
used by the tests:

```
http://localhost:5173/?schema=/test/fixtures/schema.json
```

The first screen and the labelling screen then say the schema is not
RunItBack's.
