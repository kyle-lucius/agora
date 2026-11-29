# Agora 0.3 security review

Reviewed on 2026-11-29. This is a source-code and automated-test review of
Agora Web and Agora Host. It does not include target-device or school-network
testing, penetration testing by an external party, or a formal cryptographic
proof.

## Coverage

- Inspected the WebSocket upgrade and Origin check, Noise NK handshake,
  fingerprint verification, identity signatures, session takeover, channel
  authorization, password handling, and browser rendering of untrusted text.
- Reviewed the Web and Host build and download paths. Ran Go unit tests with
  the race detector, Go vet, the Web/Host interoperability test, and the Web
  production build.
- Checked npm dependencies with `npm audit` and both Go modules with
  `govulncheck`, using `GOOS=js GOARCH=wasm` for the browser module. None of
  these scanners reported a known vulnerability at review time.

## Fixed in 0.3

- Removed the unauthenticated, unencrypted `/ws` echo endpoint from Agora Host.
  The Host now exposes only the encrypted `/chat` WebSocket endpoint. A server
  test checks that `/ws` returns 404 and that `/chat` rejects disallowed
  browser origins.

## Remaining design risks

- The eight-character Host fingerprint represents 40 bits. It must be checked
  in full with the operator in person. It offers less collision resistance
  than a full public-key fingerprint.
- Public identity keys and display words permit offline guessing of weak
  username/passcode combinations. The browser uses Argon2id, but a long,
  dedicated passcode remains essential.
- The Host sees plaintext messages and channel passwords after transport
  decryption. A channel password is also printed to the Host terminal on
  creation. Host operators and anyone who can read terminal output can see it.
- Authenticated peers have no per-user message or failed-password rate limit.
  A malicious participant can cause spam or repeated password guesses during
  one Host run. The server limits active connections to 64 and message size to
  4096 bytes; these limits do not eliminate that risk.
- The browser keeps login inputs in page memory for reconnects. Users of shared
  computers should close the page when finished.

The review does not claim that the protocol or implementation is free of
vulnerabilities. Reassess the changed authorization model before a future
multi-channel release.
