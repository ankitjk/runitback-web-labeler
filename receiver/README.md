# The receiving program

The labelling page is a static site: it can hand out files but cannot receive
one. This small program is the other end. It does two things, and only for
the labelling page:

- **Sign-in.** After a person signs in with Discord, it asks Discord who they
  are and whether they are a member of the project's Discord server. If so it
  gives the page a pass: a handle and a signature only this program can
  make. A pass lasts 7 days.
- **Handles.** A person's handle is a code this program makes from their
  Discord id with a secret key, like `rib-4k7q2m9xab`. It is the same each
  time they sign in. From the code alone it cannot be matched to the account
  without the key; whoever can read the private repo can match them, since
  each stored file's commit message gives both.
  It is what the page writes into their labels, so public label files name
  nobody.
- **Receiving labels.** It takes a label file with a pass, runs RunItBack's
  import checks on it (the same code the page uses, in `src/core`), and stores
  it in a private GitHub repo at
  `submissions/<video id>/<time>-<Discord id>/<video id>.json`. Every send is a
  new path, so nothing is ever replaced. The commit message gives the sender's
  Discord id and handle.
- **Free videos.** Before a signed-in person starts a video, the page asks
  (`POST /check`) whether it may be labelled. It may not when it is on
  RunItBack's list of videos not to label (gold, already labelled, or measured
  on), or when someone else has already sent labels for it. The same two
  checks are made again when a file arrives.

It runs on Cloudflare as a Worker. It keeps no data of its own: no database,
no log of who sent what beyond the files in the repo. When the owner has set
a Discord channel to be told (below), each message there is a second record
of which handle sent which video.

**What is kept about a person, and where:**

| What | Kept? |
|---|---|
| Discord username | No. Discord sends it at sign-in; it is not used, stored or passed on |
| Email address | No. Discord is not asked for it |
| Discord id | Yes, privately: in the path and commit message of each file sent to the private repo (the one place the id and the handle appear together), and inside the pass in the person's own browser |
| Handle (the code) | Yes: in the label files, which are public once RunItBack imports them, and in the owner's Discord channel when one is set to be told of each file |

**Status (2026-12-04): deployed, and used by the owner only.** A change here
takes effect only at the next `npx wrangler deploy`. Cloudflare lists the
latest deployment at 2026-12-04 19:00 UTC, made by the owner from their
machine while it held the code that tells a Discord channel. It runs at
`https://runitback-labels.runitback.workers.dev`, and `RECEIVER_URL` in
`src/core/project.ts` points the page at it. The tests
(`test/receiver.test.ts`) and a headless-Chrome trial play Discord and GitHub
with stand-ins. On the deployed program, made-up requests sent from a
terminal that day were answered as intended: the browser's pre-check allowed
for the page's address; a sign-in with a made-up code refused after asking
Discord; a sign-in for another page address refused; a check and a send with
a made-up pass refused. The owner then signed
in and sent one file from the public page, and it was stored in the
submissions repo as described above. It was a test and was deleted
afterwards (it remains in that repo's history). On 2026-12-04 the owner sent
a second test file, which was stored and deleted the same way. Not tried by a person: a
non-member, a second sender, the `reopen/` folder, a pass running out,
sending the same video again, or any refusal.

## What it needs

| Name | What | Where it is set |
|---|---|---|
| `DISCORD_CLIENT_ID` | The Discord application's id. Public | `wrangler.jsonc` |
| `SUBMISSIONS_REPO` | The private repo that receives files, as `owner/name` | `wrangler.jsonc` |
| `ALLOWED_REDIRECTS` | The page addresses that may use it, separated by commas | `wrangler.jsonc` |
| `DISCORD_GUILD_ID` | The Discord server whose members may label | a secret, so it is not in this public repo |
| `GITHUB_TOKEN` | A token that may write to the submissions repo and nothing else | a secret |
| `SESSION_KEY` | A long random text that signs the passes | a secret |
| `HANDLE_KEY` | A different long random text that turns a Discord id into a handle. **Never change it**: every handle would change | a secret |
| `NOTIFY_WEBHOOK` | Optional. A Discord webhook's address: the channel it belongs to is told each time a file is stored | a secret |

There is no Discord client secret: the sign-in uses the flow Discord's
documentation describes for applications without one (authorization code
with PKCE, where the code is traded with a `code_verifier` and no secret).
Discord accepted it for the owner's sign-in on 2026-12-03. Whether the
application's "Public Client" switch was on at the time was not recorded.

## Setting it up

The owner followed these steps on 2026-12-03. `npx wrangler login` and
`npx wrangler deploy` were seen to run as written, with wrangler 4.170.0.
The owner reports the rest done (the repo's token, the four
`npx wrangler secret put` commands, the Discord redirect); the deployed
program's answers show all four secrets are present, long enough and
different, not that each holds the right value. Not run:
`npx wrangler secret list`, `npx wrangler dev`, and the steps for `reopen/`
further down.

1. **The repo for the files.** A private GitHub repo with at least one commit,
   named as `SUBMISSIONS_REPO` says.
2. **A GitHub token for it.** On GitHub: Settings, Developer settings,
   Personal access tokens, Fine-grained tokens, Generate new token. Repository
   access: only the submissions repo. Permissions: Contents, read and write.
   Copy the token; it is shown once.
3. **Sign in to Cloudflare** from this folder:
   ```
   cd receiver
   npx wrangler login
   ```
4. **Deploy:**
   ```
   npx wrangler deploy
   ```
   The first time, it asks to register a `workers.dev` subdomain for the
   account and what to call it. Type one word (letters, digits and dashes),
   not an address. It then prints the program's address, like
   `https://runitback-labels.<your-subdomain>.workers.dev`. The subdomain
   names the whole Cloudflare account, and the page and the settings here
   hold the address, so it is awkward to change later.
5. **Give it its four secrets.** Each command asks for the value; paste it
   there, never into a file or a chat.
   ```
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler secret put DISCORD_GUILD_ID
   npx wrangler secret put SESSION_KEY
   npx wrangler secret put HANDLE_KEY
   ```
   For `SESSION_KEY` and `HANDLE_KEY`, run `openssl rand -base64 48` once for
   each and paste its output: the two must differ. Changing `SESSION_KEY`
   later only signs everyone out. `HANDLE_KEY` must never change, so keep a
   copy of it somewhere safe, such as a password manager: if it is lost,
   nobody's new labels can be matched to their old ones. If it ever leaks,
   anyone who knows a member's Discord id could work out their handle, and
   the key still cannot be changed without changing every handle, so treat
   it like a password.
6. **Tell Discord where people come back to.** In the Discord application's
   OAuth2 page, add each address in `ALLOWED_REDIRECTS` under "Redirects",
   character for character, including the last `/`.
7. **Turn it on in the page:** set `RECEIVER_URL` in `src/core/project.ts` to
   the address from step 4, in a pull request.

To try the page against a receiving program on your own machine, put
`VITE_RECEIVER_URL=http://localhost:8787` in `.env.local` (not committed) and
run `npx wrangler dev` here, with the four secrets and an
`ALLOWED_REDIRECTS` naming your local page (for example
`http://localhost:5173/`) in `receiver/.dev.vars` (not committed). The
deployed program does not accept a local page.

## Being told when a file arrives

Optional. A Discord webhook is an address Discord gives for one channel: a
message posted to that address appears in the channel. With one set, the
program posts a message there each time it stores a file:

```
Labels received: 412 label(s) in 3 game(s), from rib-4k7q2m9xab.
Video: https://www.youtube.com/watch?v=<video id>
Stored in: <the video's folder in the submissions repo>
```

It holds the sender's handle and never their Discord id; who the handle is
can be read in the submissions repo. Anyone who can read the channel sees
which videos arrive, so make it a channel only you can see.

1. In Discord, make a private channel in a server you own. Open the
   channel's settings (the cog beside its name), Integrations, Webhooks,
   New Webhook, then Copy Webhook URL.
2. From this folder, run the command and paste the address when it asks.
   Never put the address in a file or a chat: whoever has it can post in
   that channel.
   ```
   npx wrangler secret put NOTIFY_WEBHOOK
   ```
3. Send a file from the page: the message should appear within seconds.

If the address leaks, delete the webhook in Discord and make a new one. To
stop the messages: `npx wrangler secret delete NOTIFY_WEBHOOK`.

The owner followed steps 1 to 3 on 2026-12-04 and reports that it worked;
the message itself was seen by the owner only. Cloudflare then listed
`NOTIFY_WEBHOOK` among the secrets, and the test file was in the submissions
repo. Not tried: a message that Discord refuses, on the deployed program
(the tests cover it with a stand-in), and `npx wrangler secret delete`,
which wrangler 4.171.0 lists but which was not run.

## Opening a video for a second labeller

A video that someone has sent is closed to everyone else. To have a second
person label it on purpose, for example to compare two labellers, add a file
named exactly after the video's id to a `reopen/` folder in the submissions
repo (`reopen/abcDEF12345`; its contents do not matter). GitHub's website can
do this: Add file, Create new file (these steps were not run for this
project yet). Delete the file to close the video again.
This does not open a video on RunItBack's list: its import would refuse that
file anyway.

## What it refuses

- A request whose `Origin` is not that of a page address in `ALLOWED_REDIRECTS`,
  and a sign-in for a page address that is not in it.
- A sign-in by someone who is not a member of the server.
- A video on RunItBack's list of videos not to label, and a video someone
  else has already sent that is not in `reopen/`. Also any video when the
  list, or the record of what was sent, cannot be read: it lets nothing
  through when it cannot tell.
- A label file without a pass, or with one that ran out or was changed.
- A file that is not named `<video id>.json`, is larger than 2 MB, is not a
  label file, is gold, has no labels, or that RunItBack's import would refuse.
- A file in which no game carries the sender's handle. That includes labels
  made before the person signed in: any change made while signed in adds it.
- A file that records a labeller with something that could not be a handle.

## Known limits

- **Membership is checked at sign-in.** Someone removed from the server can
  still send until their pass runs out, at most 7 days later. Their files are
  stored under their Discord id.
- **No limit on how often one person sends.** Each send is one small commit.
- **A message to the owner's channel can be lost.** If Discord refuses it or
  does not answer within 5 seconds, or `NOTIFY_WEBHOOK` is not a Discord
  webhook's address, nothing is posted and nothing says so. The file is
  stored either way: the submissions repo is the record, not the channel.
- **The handles inside a file are written by the page**, so they are only as
  trustworthy as a file anyone could edit. The receiving program checks that
  the sender's own handle is among them; the other handles are not checked
  with anyone. The sender recorded in the path and the commit message comes
  from Discord.
- **The check on where a request comes from is per site, not per page.**
  Another page on the same host (`ankitjk.github.io`) is taken as the
  labelling page, and could read a pass kept in the browser. A program that
  is not a browser can claim any origin; that gets it nothing without a
  Discord sign-in or a pass.
- **Sign-in attempts are not limited.** Anyone can make this program ask
  Discord about a made-up code, which Discord refuses. Enough of that could
  use up the free daily allowance or get the application slowed by Discord.
- **A member can learn that a video has been sent.** `/check` tells any
  signed-in member whether someone else has sent labels for a video. It never
  says who.
- **`/check` is not limited either.** Each call asks GitHub once or twice with
  the storing token. Enough calls would use up that token's allowance, after
  which every check and send is refused until it resets: it fails closed.
- **When this program cannot be reached,** nobody can sign in, and someone
  already signed in cannot start or continue a video (except a gold file),
  since the page asks it first. The same happens when Cloudflare's free daily allowance of requests
  is used up. Labels kept in the browser can still be downloaded.
- **Two people can start the same video at once.** Neither has sent anything
  yet, so neither is stopped; the second to send is refused then.
- **Two files stored in the same second can collide.** The second is told to
  send again; nothing is replaced.
