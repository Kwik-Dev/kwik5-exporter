# dev/rest-stub — executable tests for PROTOCOL.md v1

A stub server for the Kwik Exporter REST protocol, with dummy data, so the UXP
plugin and `kwik exporter …` can be developed in parallel before either side
touches Photoshop.

```
bun run stub            # synthetic plugin: enqueue answers itself (60 ms)
bun run stub:manual     # --no-plugin: drive /next + /result by hand
```

| File | What it is |
|---|---|
| `server.ts` | the stub; implements §4–§8 of `PROTOCOL.md` |
| `run-tests.sh` | runs the whole suite, each mode against a **freshly started** stub |
| `http/01-health.http` | `health`, `state`, `OPTIONS` — schema assertions only |
| `http/02-verbs.http` | every verb in §6, one request each |
| `http/03-errors.http` | the 400/401/404/405 paths, every one with a §7 row |
| `http/04-plugin-loop.http` | the plugin half (`next`/`result`), timeout, `409 no_plugin` |
| `http/05-stub.http` | **stub-only** fields; deliberately not part of the contract |

## Running the tests

```bash
dev/rest-stub/run-tests.sh
```

That starts a synthetic stub, runs `01`–`03` and `05`, restarts the stub with
`--no-plugin`, and runs `04`. `PORT` (8790) and `TOKEN` (`stub-token`) are
overridable, as is `HTTPYAC`.

By hand, against a stub you keep running:

```bash
bun run dev/rest-stub/server.ts --token stub-token --quiet
httpyac send dev/rest-stub/http/01-health.http --all --var token=stub-token
```

**`04` needs a freshly started `--no-plugin` stub.** Its first request expects
`409 no_plugin`, which is only true while nothing has polled for 30 s — and the
file polls at step 3. Re-running it against the same process fails step 1 after
a 1-second wait. `run-tests.sh` restarts per mode to avoid this; don't "fix" it
by weakening the assertion.

**Version pinning:** these files are written for `httpyac` 6.x (`?? body
<dotted.path> <cond> <value>`). The operator is not `body.<path>` — a literal
`body.` prefix is read as a property named `body.protocol` and silently fails,
so every assert here uses a space after `body`. `httpyac` is a devDependency:
`bun install`, or `npm i -g httpyac@6`.

## Scope: what is and isn't portable

`01`–`04` assert **shapes** and protocol behaviour, so they also run against the
real `kwik exporter serve`. What is *not* portable:

* `05-stub.http` — `stub`, `server.stub`, `server.port`, the `-stub` version.
* The **data equalities** in `02` (`images == 12`, `book == book01`,
  `index.lua`, `checked == 12`, …) are the stub's dummy values; a real server
  returns real ones. Replace them, or run `02` as a smoke test only.
* `@wait = 5` in `02` assumes a 60 ms synthetic answer. A real
  `export.selections` takes seconds to minutes, so **raise `wait`** for a real
  server (e.g. `--var wait=180`) or those requests will legitimately report
  `status:"timeout"`.

## Why a stub and not Photoshop

CI cannot run Photoshop, and the plugin only exists while its panel is open. The
stub pins the contract (`PROTOCOL.md`) as executable expectations, so the CLI
server in `kwik5-CLI/host/exporter.go` and the plugin client in
`src/exporter/client.ts` can both be validated offline and stay byte-compatible.

## Not production

No persistence, no rate limiting, no real Photoshop work. `plugin`, `photoshop`
and every `data` payload are fabricated and clearly versioned `-stub`.
