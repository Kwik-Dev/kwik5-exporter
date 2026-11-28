# Security

## Reporting a vulnerability

Use GitHub's **Private vulnerability reporting** on this repository (Security → Report a
vulnerability), or email **support@kwiksher.com**. An advisory is preferred: it stays private from
the first message and we can fix, release and disclose in one place.

Please do not open a public issue for a vulnerability. We aim to answer within a week.

## What this repository holds, and what it cannot leak

* **No server.** The panel reads and writes a mailbox directory inside the user's project and polls a
  heartbeat file; nothing listens on a port and nothing leaves the machine.
* **No credentials.** The panel never sees a Polar key or a cloud token — the CLI holds those, and the
  panel never talks to the CLI's network paths.
* **The Photoshop document is the user's.** Paths come from the panel's own configuration and are
  validated before a read or a write; a malformed `kwik.json` is refused, not guessed at.

## Supported versions

The latest release of each channel is supported. Kwik is pre-1.0 where it is pre-1.0 — the
`version.txt` a release stamps and `kwik version` are the truth; older tags are not patched.

## Not a security boundary

Kwik's paid product is **Kwik Cloud** (GPU time and the credit ledger). Everything in this
repository runs on the user's machine and talks to no server of ours except where the user configures
one — so a bug here is a local bug, not a leak of someone else's data.
