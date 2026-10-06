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
| `server.ts` | the stub; implements §4–§7 of `PROTOCOL.md` |
| `http/01-health.http` | `health`, `state` |
| `http/02-verbs.http` | every verb in §6, one request each |
| `http/03-errors.http` | the 400/401/404/405 paths |
| `http/04-plugin-loop.http` | the plugin half (`next`/`result`) + `409 no_plugin`; run against `stub:manual` |

## Running the httpYac tests

Start the stub with a **known token** in one shell:

```bash
bun run dev/rest-stub/server.ts --token stub-token --quiet
```

Then, in another:

```bash
httpyac send dev/rest-stub/http/01-health.http --all --var token=stub-token
httpyac send dev/rest-stub/http/02-verbs.http --all --var token=stub-token
httpyac send dev/rest-stub/http/03-errors.http --all --var token=stub-token
```

The plugin-loop file needs the manual stub:

```bash
bun run dev/rest-stub/server.ts --token stub-token --no-plugin --quiet
httpyac send dev/rest-stub/http/04-plugin-loop.http --all --var token=stub-token
```

`--var token=…` overrides the `@token` default in the files; `--var baseUrl=…`
does the same for `@baseUrl` when the stub listens elsewhere.

## Why a stub and not Photoshop

CI cannot run Photoshop, and the plugin only exists while its panel is open. The
stub pins the contract (`PROTOCOL.md`) as executable expectations, so the CLI
server in `kwik5-CLI/host/exporter.go` and the plugin client in
`src/exporter/client.ts` can both be validated offline and stay byte-compatible.
The same `.http` files are meant to run unchanged against the real
`kwik exporter serve`.

## Not production

No persistence, no rate limiting, no real Photoshop work. `plugin`, `photoshop`
and every `data` payload are fabricated and clearly versioned `-stub`.
