# The receiving program

The labelling page is a static site: it can hand out files but cannot receive
one. This small program is the other end. It does two things, and only for
the labelling page:

- **Sign-in.** After a person signs in with Discord, it asks Discord who they
  are and whether they are a member of the project's Discord server. If so it
  gives the page a pass: their Discord username and a signature only this
  program can make. A pass lasts 7 days.
- **Receiving labels.** It takes a label file with a pass, runs RunItBack's
  import checks on it (the same code the page uses, in `src/core`), and stores
  it in a private GitHub repo at
  `submissions/<video id>/<time>-<Discord id>/<video id>.json`. Every send is a
  new path, so nothing is ever replaced. The commit message names the sender.

It runs on Cloudflare as a Worker. It keeps no data of its own: no database,
no log of who sent what beyond the files in the repo.

**Status (2026-12-03): written and tested with stand-ins, never deployed.**
The tests (`test/receiver.test.ts`) and one headless-Chrome trial play
Discord and GitHub with stand-ins. Nothing here has been run against the real
Discord, GitHub or Cloudflare. The page does not offer sign-in or sending
until `RECEIVER_URL` in `src/core/project.ts` is set.

## What it needs

| Name | What | Where it is set |
|---|---|---|
| `DISCORD_CLIENT_ID` | The Discord application's id. Public | `wrangler.jsonc` |
| `SUBMISSIONS_REPO` | The private repo that receives files, as `owner/name` | `wrangler.jsonc` |
| `ALLOWED_REDIRECTS` | The page addresses that may use it, separated by commas | `wrangler.jsonc` |
| `DISCORD_GUILD_ID` | The Discord server whose members may label | a secret, so it is not in this public repo |
| `GITHUB_TOKEN` | A token that may write to the submissions repo and nothing else | a secret |
| `SESSION_KEY` | A long random text that signs the passes | a secret |

There is no Discord client secret: the sign-in uses the flow Discord's
documentation describes for applications without one (authorization code
with PKCE, where the code is traded with a `code_verifier` and no secret).
**This has not been tried against Discord yet.** If Discord refuses the
trade, look first at the "Public Client" switch on the application's OAuth2
page.

## Setting it up

The `wrangler` commands below are from Cloudflare's documentation as read on
2026-12-03. They have not been run for this project yet; this section will be
corrected after the first deployment.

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
   It prints the program's address, like
   `https://runitback-labels.<your-subdomain>.workers.dev`.
5. **Give it its three secrets.** Each command asks for the value; paste it
   there, never into a file or a chat.
   ```
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler secret put DISCORD_GUILD_ID
   npx wrangler secret put SESSION_KEY
   ```
   For `SESSION_KEY`, make a random one with `openssl rand -base64 48` and
   paste its output. Changing it later signs everyone out.
6. **Tell Discord where people come back to.** In the Discord application's
   OAuth2 page, add each address in `ALLOWED_REDIRECTS` under "Redirects",
   character for character, including the last `/`.
7. **Turn it on in the page:** set `RECEIVER_URL` in `src/core/project.ts` to
   the address from step 4, in a pull request.

To try the page against a receiving program on your own machine, put
`VITE_RECEIVER_URL=http://localhost:8787` in `.env.local` (not committed) and
run `npx wrangler dev` here, with the three secrets and an
`ALLOWED_REDIRECTS` naming your local page (for example
`http://localhost:5173/`) in `receiver/.dev.vars` (not committed). The
deployed program does not accept a local page.

## What it refuses

- A request whose `Origin` is not that of a page address in `ALLOWED_REDIRECTS`,
  and a sign-in for a page address that is not in it.
- A sign-in by someone who is not a member of the server, or whose Discord
  username could not be a handle (letters, digits, `_`, `-`, `.` only).
- A label file without a pass, or with one that ran out or was changed.
- A file that is not named `<video id>.json`, is larger than 2 MB, is not a
  label file, is gold, has no labels, or that RunItBack's import would refuse.
- A file in which no game is recorded as labelled by the sender, or which
  records a labeller whose name could not be a handle.

## Known limits

- **Membership is checked at sign-in.** Someone removed from the server can
  still send until their pass runs out, at most 7 days later. Their files are
  stored under their Discord id.
- **No limit on how often one person sends.** Each send is one small commit.
- **The handles inside a file are written by the page**, so they are only as
  trustworthy as a file anyone could edit. The receiving program checks that
  the sender's own username is among them; the other handles are not checked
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
- **Two files stored in the same second can collide.** The second is told to
  send again; nothing is replaced.
