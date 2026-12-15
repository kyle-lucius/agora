# Agora Web

The web client lives in this repository. Agora Host is built separately from
the sibling `agora-host` project. Its Windows and Linux executables are under
`downloads/`.

## Build and publish

Agora uses `MAJ.MIN` release versions. The current release is `2.0`.
The web UI reads the first two components of the npm version in
`package.json` at build time. npm metadata keeps a patch component. Keep the
web version and the Host version in sync when refreshing the download
packages. The chat protocol version is tracked separately.

Use Node.js 22.12+ and Go 1.26+. Run `npm ci` and `npm run build`. The build
type-checks React, compiles the Noise/identity module to WebAssembly, and
stages the generated HTML, bundles and crypto runtime in the repository root.
The build also bundles the Noto Sans web fonts and their OFL licenses under
`web-assets/`. Font requests stay on the same origin as the app.
Commit the staged site files along with the source when publishing through the
existing GitHub Pages branch/root configuration for `/agora/`.

After editing Simplified Chinese translations or the shorter Cglish copy in
the generator, run `uv run scripts/generate-cglish.py`. Add `--check` to verify it
without writing. The script preserves punctuation and placeholders and puts
English phrases in lowercase double quotes. It keeps the `y` and `w` of written Pinyin lowercase and uses
U+E000–U+E003 for tones 1–4 and `※` for neutral tone.

- `/agora/` verifies the Host's eight-character fingerprint code before login.
  Enter an IP address with an optional port. Both the web client and Host default
  to port `6766`. Put IPv6 addresses in brackets when supplying a port.
- `/agora/#/app` is the chat workspace. Refreshing returns to login.
- `/agora/host/` offers downloads named `agora-host-<version>-<platform>-amd64` (with `.exe` on Windows) and launch instructions.

Run `npm run dev` for development, or `npm run preview` after building to
preview the complete output, including downloads. To accept the development origin, launch
Host with `--origin http://localhost:5173` when using the
default Vite origin. For the automated protocol test, build first and run
`npm test`. It builds the sibling Host source as a native executable for a
temporary loopback test. Set `AGORA_HOST_BINARY` to test a specific executable.

## Channels

Anyone can share a channel without a password from its sidebar menu. Only
channel owners and admins can share password-protected channels, after confirming
the warning. The invitation goes to the open chat and lets recipients join without
a password. It expires
when its message leaves the Host’s live message window, the channel closes, or
its password changes. Channel bans still apply.

Agora uses channel protocol 14. Before login, the web client checks the Host
version over the encrypted connection and requires a Host at least as new
as the web build.
Build and run the sibling Host source for local development. Agora Hub stays
subscribed throughout the connection. The sidebar lists subscribed channels.
Open channel discovery from the add button to browse public channels or include
private channels. Switching between subscriptions leaves membership intact.
Skirmish is a permanent public channel without an owner. Every member can
set or remove titles and kick other members in Skirmish. Anyone who leaves
or is kicked can rejoin from Discover.

The Users tab in Discover lists online users and can also show up to 96
recently disconnected identities from the current Host session. Selecting someone immediately
opens a private chat in your sidebar. The other person sees the entry after
the first message arrives. Messages and attachments sent to a disconnected
identity are queued in Host memory and delivered when that identity signs in
again. Each recipient can have up to 16 pending messages and 10 MiB of
attachments. Restarting Host clears pending messages.

Custom channels can be managed by their current owner. Ownership follows
subscription order when the owner leaves, and a departure that reduces a
channel to one member dissolves it. Changing a password can preserve existing
subscriptions or require everyone except the owner to subscribe again. The
browser keeps a bounded live message list per subscription in page memory.
The owner can transfer control from the members dialog or mute a member for
1, 5, 15, or 60 minutes. Mutes expire automatically or can be lifted early.
The owner and admins can set or remove a member's colored title badge in the
members dialog. Admins can edit their own titles and other members' titles
except the owner's. A title belongs to that channel subscription. New messages
carry the title assigned at send time.

Replies reference the original message by ID. Host adds a fixed mention of its
author at the start of the message, including for self-replies. The browser creates a single-line
excerpt of up to 48 graphemes from its own cache and retains it with the reply.
An unavailable original is labeled accordingly. Mentions bind selected text to
a member's identity and are validated by Host at send time. Channel unread
counts and mention markers, plus the total in the tab title, are local to the
page and clear when the channel is viewed in the foreground.

Right-click the message field to switch directly between plain text and Markdown.
Markdown uses a multiline editor with formatting buttons. Press Ctrl+Enter
or Cmd+Enter to send. Switching to Markdown clears any selected attachment.
Markdown messages support image URLs via `![alt](https://…)` and LaTeX math
via `$…$` inline or separate `$$` lines around a display equation. The Cglish
interface displays emphasis upright.

## Identity and transport

The client uses the v2 Noise and Ed25519 protocol documented by Agora Host.
It derives a deterministic seed with Argon2id (64 MiB, 3 passes, 1 lane,
32-byte output). The salt is SHA-256 of the UTF-8 bytes of
`agora-identity-v1`, a zero byte, and the Go whitespace-trimmed username.
The passcode is encoded as UTF-8 without normalization. Changing either
input changes the identity. Public identifiers can expose weak passcodes to
offline guessing, so use a dedicated, long passcode.

Credentials are remembered for reconnects within the current page and cleared on
leaving or refreshing it. Conversation state and messages are kept in page memory.
The 0.3 code review removed the unused plaintext WebSocket echo endpoint.
The eight-character Host fingerprint is 40 bits, and public identity values
permit offline guesses of weak passcodes. Use a long, dedicated passcode and
verify the complete fingerprint with the Host operator.

Message reactions work in channels and private chats. Only the message author
receives the usernames and identity codes behind each count. The Host retains
bounded reaction metadata for recent live messages without storing message text.

Use the link button to attach one file per message, up to 5 MiB. PNG, JPEG,
and GIF images within the preview size limits can be viewed in the chat.
Attachments are held in memory by the recipient’s tab and, while waiting for
offline delivery, by the Host.

## Agora Party

Run `npm run party` after `npm ci` on Linux or Windows x64. The launcher
starts the bundled Host on 127.0.0.1:6766 and Vite on 127.0.0.1:5173.
Open [Quick Play](http://127.0.0.1:5173/agora/?play) to join the first
available Maze Duel room or create one. Open the link again in a second
window to play together. [Game library](http://127.0.0.1:5173/agora/?play=library)
opens the upload and room browser. Both links generate a temporary identity
per page load and verify the local child Host fingerprint. For a persistent
identity, use the normal login at /agora/. Ctrl+C stops both services.

Use **Add a space → Agora Party** to open Maze Duel or join a public room.
A single browser can host two keyboard players. Red uses WASD and Space,
green uses the arrow keys and M. With two connected browsers each player
can use either set of keys or touch controls. Joining or leaving starts a
fresh match. Click the arena to focus it. Turn left or right and drive
forward or backward. Shots bounce and can knock out their owner. Collect
a lightning tile for a short speed boost. Against an inner maze wall, turn
12–32° away from straight on. A purple dot marks the exit for a shot that
can cross that wall once. Subsequent hits bounce as usual. The last player standing scores
a point and each round gets a new maze. The globe button changes the local
game language without rejoining. Use **Upload game** for self-contained UTF-8 HTML files.
See the [Chinese author guide](party/README.md), [example](party/counter.html)
and [TypeScript declarations](party/agora-party.d.ts). Use HTTPS or localhost
for Web Crypto digest checks. Only run games you trust.
