# Kwik Exporter REST protocol — v1

The wire contract between **kwik5-CLI** (`kwik exporter …`) and the **Kwik Exporter** UXP
plugin. This file is the **source of truth** for the wire; `kwik5-CLI` will host a mirrored
copy alongside `SPEC.md §28` and `host/exporter.go` when that side lands (see §10).

Status: **draft, v1**. The stub in `dev/rest-stub/` is the executable form of this document.

---

## 1. Roles and topology

A UXP plugin **cannot listen on a socket**: UXP exposes a WebSocket *client*, `fetch` and
`XHR` only, and hosting an HTTP server requires a C++ hybrid plugin. So the direction is
fixed:

```
        ┌──────────────────────────┐          ┌───────────────────────────┐
        │  kwik5-CLI               │          │  Adobe Photoshop          │
        │  `kwik exporter serve`   │  HTTP    │  Kwik Exporter UXP panel  │
        │  loopback server :8790   │◀────────▶│  outbound client only     │
        └──────────────────────────┘ 127.0.0.1└───────────────────────────┘
```

* **The CLI is the server.** It owns the command queue, the result store and the project
  context.
* **The plugin is the client.** It long-polls for work and posts results. It never accepts
  a connection.
* Other CLI invocations (`kwik exporter export …`) are *also* clients of that server; the
  one-shot command enqueues a verb and waits for the result.

Consequences worth stating: the plugin only exists while its panel is open
(`"loadEvent": "use"` in `plugin/manifest.json`), and it has no address to dial *to* until
it has read the discovery file. "The extension is available" therefore means "the panel has
connected to our server", not "we can reach the extension".

### 1.1 Plugin prerequisites

The plugin makes **outbound** HTTP requests to loopback, which UXP gates behind
`requiredPermissions.network.domains`. This is a required change:

```json
"requiredPermissions": {
  "network": { "domains": ["https://kwiksher.com", "http://localhost/"] }
}
```

Use `localhost`, not `127.0.0.1` — UXP domain matching and macOS ATS treat them differently,
and only the hostname form is reliable for the insecure `http://` scheme. The server still
binds `127.0.0.1`; `localhost` resolves there. Verify this on the target Photoshop build
before building the client (see the risk note in `SPEC.md §28`).

---

## 2. Discovery

The server writes this file at startup (mode `0600`) and deletes it on clean shutdown:

```
<project-root>/.kwik/exporter.json
```

```json
{
  "protocol": 1,
  "host": "127.0.0.1",
  "port": 8790,
  "token": "b1f2…64 hex chars…",
  "pid": 42817,
  "project": "/Users/me/GitHub/MyBook",
  "startedAt": "2026-10-06T09:50:12Z"
}
```

The plugin resolves `<project-root>` in this order:

1. the persisted project-folder token the panel already stores when the user picks a folder
   (`selectProjectFolderHandler.ts` → `persistent-project-folder`), otherwise
2. by scanning upward from the folder the user selected for a `.kwik/project.json` marker —
   the file `kwik new` writes, and the CLI's own definition of "a kwik project".

Neither step is implemented in `src/` yet; the plugin work in `feat/rest-transport` adds (1)
and (2). If neither resolves, the panel shows "not connected" and retries with backoff.

---

## 3. Authentication and version

Every request carries the token:

```
Authorization: Bearer <token>
```

`?token=<token>` is accepted for tools that cannot set headers; the CLI itself never uses it,
and a server should not log query strings.

The token's real purpose: it **prevents a client that cannot read the discovery file from
driving an open panel**, and it makes a stale client on a recycled port fail loudly. It is
**not** a security boundary against a same-user process — that process can read the `0600`
file and copy the token. The server binds `127.0.0.1` only, so there is no remote exposure to
worry about.

**Protocol version.** Every request that carries a body (`/enqueue`, `/result`) MUST include
`"protocol": 1`. A missing or mismatched value is `400 protocol_mismatch`. `GET /exporter/health`
is deliberately **exempt** so a mismatched client can still discover the server's version and
report "update the plugin" instead of failing blind.

---

## 4. Endpoints

| Method | Path | Caller | Purpose |
|---|---|---|---|
| `GET` | `/exporter/health` | both | handshake: protocol, plugin version, project, capabilities |
| `GET` | `/exporter/state` | CLI | process/panel/project snapshot for `status --json` |
| `GET` | `/exporter/next?wait=<s>` | plugin | long-poll for the next command; `204` when idle |
| `POST` | `/exporter/result` | plugin | `{protocol, id, ok, log, data, error}` — resolves the enqueue waiter |
| `POST` | `/exporter/enqueue` | CLI | queue a verb; block or return `202` (see §5.2) |

`OPTIONS` is answered `204` on every path, **before** auth, so the panel's preflight never
fails on a token problem.

### 4.1 `GET /exporter/health`

```json
{
  "protocol": 1,
  "plugin": "0.1.0",
  "photoshop": "25.9.0",
  "project": "/Users/me/GitHub/MyBook",
  "connected": true,
  "capabilities": ["export", "validate", "groups", "safeArea"],
  "verbs": ["ping", "project.open", "export.selections", "…"]
}
```

`plugin` is the UXP bundle version from `plugin/manifest.json` (currently `0.1.0`).
`connected` reflects whether a plugin client held a long-poll within the last 30 s. A
development stub may add extra fields; a real client must ignore unknown keys.

### 4.2 `GET /exporter/state`

The CLI-side view used by `kwik exporter status`:

```json
{
  "protocol": 1,
  "server": { "pid": 42817, "port": 8790, "startedAt": "2026-10-06T09:50:12Z", "uptime_s": 42 },
  "photoshop": { "running": true, "plugin": "0.1.0", "photoshop": "25.9.0" },
  "panel": { "connected": true, "last_poll_s_ago": 1 },
  "project": { "root": "/Users/me/GitHub/MyBook", "book": "book01", "active_document": "page01.psd" },
  "queue": { "pending": 0, "in_flight": 0, "completed": 3 }
}
```

---

## 5. Envelope

### 5.1 Command (server → plugin)

`GET /exporter/next` returns one command, or `204 No Content` if the wait expired:

```json
{
  "protocol": 1,
  "id": "cmd-0007",
  "verb": "export.images",
  "args": { "psds": ["page01.psd"], "selectionOnly": false },
  "enqueuedAt": "2026-10-06T09:50:31Z",
  "deadline": "2026-10-06T09:52:31Z"
}
```

`wait` semantics: seconds, default **25**; **`0` means return immediately** with `204` if the
queue is empty. A negative or non-numeric value is `400 bad_request`.

### 5.2 Enqueue (CLI → server)

`POST /exporter/enqueue`

```json
{
  "protocol": 1,
  "verb": "export.images",
  "args": { "psds": ["page01.psd"], "selectionOnly": false },
  "id": "exp-0001",
  "wait": 120
}
```

* `id` is optional; the server assigns `cmd-<n>` (zero-padded to 4) when absent. Ids are
  **single-use**: enqueuing an already-issued id is `400 bad_request`.
* `wait` is seconds; absent or `0` means fire-and-forget and returns **202** immediately:

```json
{ "protocol": 1, "id": "exp-0001", "verb": "export.images", "status": "queued" }
```

* `wait > 0` blocks until the result arrives, then returns **200** with a Result (§5.4).

### 5.3 Result (plugin → server)

`POST /exporter/result`

```json
{
  "protocol": 1,
  "id": "cmd-0007",
  "ok": true,
  "log": ["page01.psd: 12 layers", "wrote assets/images/page01/…"],
  "data": { "images": 12, "thumbnails": 1 },
  "error": null
}
```

Response:

```json
{ "protocol": 1, "id": "cmd-0007", "accepted": true }
```

Failure uses `"ok": false` and `"error": { "code": "plugin_error", "message": "…" }`. An
unknown id — including a **second** result for an id already answered — is `404 unknown_id`;
ids are single-use for results too.

### 5.4 Result returned to the enqueue caller

```json
{
  "protocol": 1,
  "id": "exp-0001",
  "verb": "export.images",
  "ok": true,
  "status": "done",
  "duration_ms": 1234,
  "log": ["…"],
  "data": { "images": 12, "thumbnails": 1 },
  "error": null
}
```

**`status` ∈ `done | error | timeout`** — nothing else. A blocking enqueue always answers HTTP
**200** with this envelope; failures are carried *inside* it, not by the HTTP status:

| `status` | meaning | `error.code` |
|---|---|---|
| `done` | the verb completed | `null` |
| `error` | the plugin rejected or failed the verb | `plugin_error` (or `bad_request`) |
| `timeout` | the plugin did not answer within `wait` | `timeout` |

`duration_ms` is measured wall time from enqueue to resolution. `queued` is **not** a Result
status — it appears only in the `202` body of §5.2.

---

## 6. Verbs

`args` and `data` are verb-specific. Every verb returns `data` (possibly `{}`) and may
return `log`. Arguments in **bold** are required. Entries marked † are accepted for forward
compatibility but are **not honoured** by the current handler — a client must not rely on
them.

| Verb | `args` | `data` | Panel action it replaces | Source |
|---|---|---|---|---|
| `ping` | — | `{pong, photoshop, documents}` | — | — |
| `project.status` | — | `{root, book, psds[], active_document, connected}` | — | — |
| `project.open` | **`root`** | `{root, book, psds[], history[]}` | Select Folder | `selectProjectFolderHandler` |
| `project.new` | **`dest`**, `orientation`, `book`, `withSample` | `{root, book}` | Settings ▸ Create | `newProjectHandler` |
| `project.show` | `what: root\|book` | `{path}` | Show Folder | `shell.openPath` |
| `book.new` | **`name`** | `{book}` | New Book | `newBookHandler` |
| `book.select` | **`path`** | `{book}` | Select Book | `selectProjectBookHandler` |
| `psd.scan` | **`folder`** | `{psds:[{name, alias}]}` | Select PSD | `selectPSDHandler` |
| `history.list` | — | `{entries[], count}` | History tab | `readHistory` |
| `history.clear` | — | `{entries: [], count: 0}` | — | `writeHistory` |
| `export.selections` | `selections[]`, `all`, `images`, `code`, `thumbnails`, `textRange`† | `{pages, images, thumbnails, files[]}` | Publish ▸ popup | `publishSelectionsHandler` |
| `export.code` | `psds[]`†, `skipScenes` | `{files[]}` | Export Code | `publishCodeHandler` |
| `export.images` | `psds[]`†, `selectionOnly` | `{images, files[]}` | Export Images | `publishAssetsHandler` |
| `export.scenesIndex` | `selections[]`, `active` | `{index, main}` | (implied by Publish) | `publishScenesIndex` |
| `validate.layers` | — | `{checked, renamed[], moved[], opacity_fixed}` | Validate Name & Opacity | `validateLayerNamesHandler` |
| `groups.list` | — | `{groups:[{name, parent, selected}]}` | Layer Groups ▸ Refresh | `loadUnmergedGroups` |
| `groups.unmerge` | **`groups[]`** | `{groups[]}` | Layer Groups ▸ Unmerge | `unmergeHandler` |
| `groups.cancel` | **`groups[]`** | `{groups[], removed}` | Layer Groups ▸ Cancel | `unmergeCancelHandler` |
| `safeArea.create` | — | `{name, bounds}` | Tools ▸ Create Safe Area | `createSafeAreaLayer` |
| `simulator.load` | **`path`** | `{launched, path}` | Load Simulator | `loadSimulatorHandler` |

Notes on the honest parts of this table:

* `safeArea.create` takes **no arguments**. `createSafeAreaLayer()` hard-codes `1920×1280`
  and swaps to portrait from the active document, so the layer is named
  `Safe Area <w>x<h> <Portrait|Landscape>` — the name in `data` is not fixed.
* `validate.layers` takes **no arguments** and returns `void`; the handler renames layers,
  moves out-of-bounds layers, and raises zero-opacity layers to 1. Its `data` is the
  server's summary of what it changed, not something the plugin currently returns.
* `history.list` / `history.clear` return `count` alongside `entries` so an empty list is
  distinguishable from a missing field without array-emptiness operators.
* `psd.scan` returns UXP `File` entries; `alias` is derived (the basename without `.psd`),
  and `selected` is not known at scan time — it is panel state.
* `export.images` acts on the **active document**; `psds` only feeds the count message.
  `export.selections.textRange` is passed through but ignored (`// TODO props.textRange`).

Panel-only actions are **not** verbs: opening a native picker (`fs.getFolder()`, which is the
only picker in `src/`) is a UI interaction, not a command. The verbs it feeds
(`project.open`, `book.select`, `psd.scan`) take the resulting path directly, so the CLI
never needs a dialog. The Publish settings popup **is** modelled, as the option flags of
`export.selections`.

---

## 7. Errors

Server responses use a stable shape:

```json
{ "protocol": 1, "error": { "code": "unknown_verb", "message": "export.all is not a verb", "hint": "…" } }
```

HTTP status codes describe **request-level** outcomes only. A verb that ran and failed is a
HTTP 200 Result with `status:"error"` (§5.4) — there is deliberately no `500`/`504`.

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `bad_request` | malformed JSON, missing/invalid arg, non-object `args`, duplicate `id` |
| 400 | `unknown_verb` | verb not in the catalog (§6) |
| 400 | `protocol_mismatch` | missing or wrong `protocol` in a body-carrying request |
| 401 | `unauthorized` | missing/wrong token |
| 404 | `unknown_id` | `/result` for an id never issued, or already answered |
| 404 | `unknown_path` | a path outside the endpoint set |
| 405 | `method_not_allowed` | wrong method on a known path |
| 409 | `no_plugin` | a **blocking** (`wait > 0`) enqueue and no panel is connected |

`kwik5-CLI` maps these to its own exit codes (SPEC §13):

| Wire outcome | CLI exit |
|---|---|
| `200` + `status:"done"` | 0 |
| `200` + `status:"error"` | 3 |
| `200` + `status:"timeout"` | 12 |
| `409 no_plugin` | 12 |
| Photoshop not running at all | 11 |
| anything unexpected | 10 |

---

## 8. Versioning

* `protocol` is an integer. It is required in `/enqueue` and `/result` bodies (§3) and is
  present in every response. `/health` is exempt so a mismatch is discoverable.
* `plugin` is the UXP bundle version (`plugin/manifest.json` → `version`).
* `capabilities` lets the plugin advertise optional feature groups; a CLI verb whose
  capability is missing fails with `400 bad_request` and a hint, not a silent no-op.
* Additive changes (a new verb, a new `data` field) do **not** bump `protocol`. Removing or
  re-typing an existing field does.

---

## 9. Transport alternatives

The transport is deliberately a thin layer under this contract so it can be swapped without
touching the verb catalog:

* **`http-poll` (default)** — what this document describes. Stdlib-only on the Go side
  (no WebSocket dependency in `go.mod`), and it avoids the UXP WebSocket regressions
  reported across Photoshop versions.
* **`file` (fallback)** — a mailbox directory instead of sockets
  (`<proj>/.kwik/exporter/{outbox,inbox}/<id>.json`, atomic tmp+rename writes, plugin polls
  every 250 ms–1 s). Zero network permissions, immune to manifest/ATS issues; latency is one
  poll interval. Selected with `kwik exporter serve --transport file`.
* **`ws` (not planned)** — would need a Go WebSocket dependency and is fragile in UXP.

---

## 10. The stub, and where the canonical copy lives

`dev/rest-stub/server.ts` implements this document with **dummy data** so the plugin and the
CLI can be developed in parallel before either side talks to Photoshop. It is a development
tool, not a second implementation: dummy `data` values are marked as such, and the stub-only
fields it adds (`stub`, `server.stub`) are asserted only by `dev/rest-stub/http/05-stub.http`.

The **canonical** home of this file and the executable `.http` suite is intended to be
`kwik5-CLI` (next to `SPEC.md §28` and `host/exporter.go`), because the server, the CLI client
and the Go test harness all live there and CI runs there. Until that lands, this repo holds
the single copy; when it moves, this file keeps a pointer rather than a divergent duplicate.
