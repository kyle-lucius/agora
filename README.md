# Agora Web

The web client lives in this repository. Agora Host is built separately from
the sibling `agora-host` project. Its Windows and Linux executables are under
`downloads/`.

## Build and publish

Agora uses `MAJ.MIN` release versions. The current build is `2.3`.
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

Use the left rail to switch the sidebar between Channels, Private chat and
Agora Party. The open conversation stays visible until you pick a chat or
room. The plus button opens the discovery window for the selected section.

Anyone can share a channel without a password from its sidebar menu. Only
channel owners and admins can share password-protected channels, after confirming
the warning. The invitation goes to the open chat and lets recipients join without
a password. It expires
when its message leaves the Host’s live message window, the channel closes, or
its password changes. Channel bans still apply.

Right-click a name in the current channel or direct chat to compose a private
sticker prank. Layer up to five emoji, drag to position, resize or rotate, and
add a short caption. The recipient can dismiss the overlay with Escape, click
to close, or mute pranks from the sender until disconnect. It closes after six
seconds and does not appear in chat history. A focused, visible tab requests
fullscreen on receipt. If the browser denies automatic entry, the overlay
offers a fullscreen button. Closing the overlay only exits fullscreen when
the overlay itself entered it.

Agora uses channel protocol 15. Before login, the web client checks the Host
version over the encrypted connection and requires a Host at least as new
as the web build.
Build and run the sibling Host source for local development. Agora Hub stays
subscribed throughout the connection. The sidebar lists subscribed channels.
Choose **Channels → +** to find or create a channel. Enable **Show private channels**
to include password-protected channels. Switching between subscriptions leaves membership intact.
Skirmish is a permanent public channel without an owner. Every member can
set or remove titles and kick other members in Skirmish. Anyone who leaves
or is kicked can rejoin from **Discover channels**.

**Private chat → +** lists online users and can also show up to 96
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
Right-click a member in the right sidebar for the actions available to your
role. Drag its divider to resize it or drag to the right edge to hide it.
Use the arrow on the right to reopen the sidebar.
The owner can transfer control or mute a member for
1, 5, 15, or 60 minutes. Mutes expire automatically or can be lifted early.
The owner and admins can set or remove a member's colored title badge. Admins can edit their own titles and other members' titles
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

## Agora Toolbox

After signing in, select Toolbox in the left rail. Use the plus button above
the sidebar to open a Calculator, Stopwatch or Countdown. The sidebar lists
up to nine independent tool instances. Select an instance to show it in the
main pane, drag to reorder, or right-click to rename or close it. Select a
channel, direct conversation or party to switch back. The calculator also accepts keyboard input.

Tools run locally without a desktop client or browser extension. Stopwatches
and countdowns keep time while you chat. A countdown that finishes in
another view shows a clickable in-page reminder. Browsers can delay reminders
while the page is suspended. Closing a tool discards its state. Disconnecting
from the Host clears every instance.

Private messages, mentions, pokes and pranks trigger in-page notifications
while using tools. Only viewing the chat clears its unread count. Pranks
are never played back after returning. See [ROADMAP.md](ROADMAP.md).

## Agora Party

Run `npm run party` after `npm ci` on Linux or Windows x64. The launcher
starts the bundled Host on 127.0.0.1:6766 and Vite on 127.0.0.1:5173.
Open [Quick Play](http://127.0.0.1:5173/agora/?play) to join the first
available Maze Duel room or create one. Open the link again in a second
window to play together. [Game library](http://127.0.0.1:5173/agora/?play=library)
opens the upload and room browser. These links generate a temporary identity
per page load and verify the local child Host fingerprint. For a persistent
identity, use the normal login at /agora/. Ctrl+C stops both services.

Use **Agora Party → +** to create or join a room. The upload icon in the game library opens the publishing form.

### Spectators

In [the game library](http://127.0.0.1:5173/agora/?play=library), use the eye
beside a live room, choose a player, and confirm. Use the selector in the
room header to change perspective without reloading. The player sees the
audience in the header and sidebar. Spectators see the selected game view
and room chat, but cannot send game input or room chat. Up to eight
spectators can watch a multiplayer room even when all player seats are
taken. If the selected player leaves, the view follows the remaining host.
When the last player leaves the room closes.

The viewer renders shared game state locally. Maze Duel highlights the
selected vehicle on the common map. In Sketch & Guess the artist's view
includes choices and the answer. Guesser views show hints and progress.
No screen capture, private practice drawing or unsent text is shared.

### Sketch & Guess

Open [Sketch & Guess](http://127.0.0.1:5173/agora/?play=draw) in two to
eight windows. The host can choose 1–3 rounds and 45, 60 or 90 seconds per
drawing. Use Free draw to try the tools privately while waiting.

The host chooses a word pack. Mixed offers one Minecraft item and two
everyday terms. Minecraft items, Random words and Classic each draw three
options from one source. Each card names its category. The built-in game
requests small batches from the Host, which handles the Internet requests.
Only selected terms are sent to players entitled to see them. The 125
classic prompts live in ten small web files under `party/words/`. Publish
these along with the web app. Local Quick Play serves them through Vite.

Each player draws once per round. The artist picks one of three prompts.
Other players type guesses below the canvas. Room chat is separate. Word
length appears halfway through and the initial appears in the last quarter.
A correct guess earns 60–100 points, with 40 for the artist per solve.
New arrivals can guess immediately and take the next available drawing
slot at the end of the round. The local match gallery replays drawings
seen during the match. Starting a new match clears it.

### Maze Duel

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
