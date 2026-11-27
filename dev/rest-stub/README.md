# dev/rest-stub — the exporter stub

Implements [`PROTOCOL.md`](../../PROTOCOL.md) with dummy data, so the HTTP API and the
mailbox can both be exercised with **no Photoshop and no kwik5-CLI**.

```bash
bun run stub                          # HTTP API on :8790, synthetic plugin
bun run stub --mailbox /tmp/kwik-mb   # …and drive a real outbox/inbox mailbox
bun run stub --help
```

Two modes:

* **synthetic** (default) — the stub answers each command itself after `--latency` ms. Fast;
  what the HTTP API reference is written against.
* **`--mailbox <dir>`** — commands are written to `<dir>/outbox/<id>.json` and a simulated
  plugin consumes them, writes `<dir>/inbox/<id>.result.json`, keeps `<dir>/plugin.json`
  fresh, and deletes the command. This exercises the atomic-write, heartbeat and
  stale-sweep paths the real plugin will use, and it is how the CLI side can be developed
  before the panel exists.

```
$ bun run stub --mailbox /tmp/kwik-mb
$ curl -s -XPOST localhost:8790/exporter/enqueue -H 'content-type: application/json' \
    -d '{"protocol":1,"verb":"ping","args":{},"wait":5}'
$ find /tmp/kwik-mb -type f
/tmp/kwik-mb/outbox/.keep
/tmp/kwik-mb/inbox/cmd-0001.result.json
/tmp/kwik-mb/plugin.json
```

Stub-only fields (`stub`, `cli: "0.0.0-stub"`, the `-stub` versions) are not part of
`PROTOCOL.md`.

## The API reference lives in the CLI repo

The readable, runnable documentation for the HTTP API is
`kwik5-CLI/test/http/exporter/` — one file per endpoint plus one request per verb with its
parameters. It is *documentation first*; the contract tests belong in the CLI's `test/go/`
and `test/internal/`.

Run the reference against this stub:

```bash
~/GitHub/kwik5-CLI/test/http/exporter/run.sh
```

## Not production

No persistence, no rate limiting, no real Photoshop work. Every `data` payload is
fabricated.
