# Agora Web

The web client lives in this repository. Agora Host is built separately from
the sibling `agora-host` project. Its Windows and Linux executables are under
`downloads/`.

## Build and publish

Use Node.js 22.12+ and Go 1.26+. Run `npm ci` and `npm run build`. The build
type-checks React, compiles the Noise/identity module to WebAssembly, and
stages the generated HTML, bundles and crypto runtime in the repository root.
Commit the staged site files along with the source when publishing through the
existing GitHub Pages branch/root configuration for `/agora/`.

- `/agora/` connects to a Host and verifies its full fingerprint before login.
- `/agora/#/app` is the chat workspace. Refreshing returns to login.
- `/agora/host/` offers the downloads and launch instructions.

Run `npm run dev` for development, or `npm run preview` after building to
preview the complete output, including downloads. To accept the development origin, launch
Host with `--origin http://localhost:5173` when using the
default Vite origin. For the automated protocol test, build first and run
`npm test` on Linux x86-64. On other systems set `AGORA_HOST_BINARY` to a
native Host executable. The test uses only a temporary loopback Host.

## Identity and transport

The client uses the v2 Noise and Ed25519 protocol documented by Agora Host.
It derives a deterministic seed with Argon2id (64 MiB, 3 passes, 1 lane,
32-byte output). The salt is SHA-256 of the UTF-8 bytes of
`agora-identity-v1`, a zero byte, and the Go whitespace-trimmed username.
The passcode is encoded as UTF-8 without normalization. Changing either
input changes the identity. Public identifiers can expose weak passcodes to
offline guessing, so use a dedicated, long passcode.

Credentials, conversation state and messages are kept in page memory.
The independent security review is still pending.
