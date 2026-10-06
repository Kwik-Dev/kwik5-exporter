# Kwik Exporter REST protocol — v1

The wire contract between **kwik5-CLI** (`kwik exporter …`) and the **Kwik Exporter** UXP
plugin. This file is the **source of truth**; `kwik5-CLI/SPEC.md §28` mirrors it and the
Go implementation lives in `kwik5-CLI/host/exporter.go`.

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

---

## 2. Discovery

The server writes this file at startup and deletes it on clean shutdown:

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

The plugin resolves `<project-root>` from the project it was pointed at (a kwik project is a
directory containing `.kwik/project.json`) and reads this file with
`storage.localFileSystem` — `localFileSystem: "fullAccess"` is already granted by
`plugin/manifest.json`. If the file is absent or `protocol` does not match, the panel shows
"not connected" and retries with backoff.

---

## 3. Authentication

Every request carries the token:

```
Authorization: Bearer <token>
```

`?token=<token>` is accepted as an equivalent for tools that cannot set headers. A missing
or wrong token is a `401`. The token exists so that **no other local process** can drive an
open panel; it is not a network security boundary (the server binds `127.0.0.1` only).

---

## 4. Endpoints

| Method | Path | Caller | Purpose |
|---|---|---|---|
| `GET` | `/exporter/health` | both | handshake: protocol, plugin version, project, capabilities |
| `GET` | `/exporter/state` | CLI | process/panel/project snapshot for `status --json` |
| `GET` | `/exporter/next?wait=<s>` | plugin | long-poll for the next command; `204` when idle |
| `POST` | `/exporter/result` | plugin | `{id, ok, log, data, error}` — resolves the enqueue waiter |
| `POST` | `/exporter/enqueue` | CLI | queue a verb; block or return `202` (see §5.2) |

`OPTIONS` is answered `204` on every path.

### 4.1 `GET /exporter/health`

```json
{
  "protocol": 1,
  "plugin": "0.2.0",
  "photoshop": "25.9.0",
  "project": "/Users/me/GitHub/MyBook",
  "connected": true,
  "capabilities": ["export", "validate", "groups", "safeArea"],
  "verbs": ["ping", "project.open", "export.selections", "…"]
}
```

`connected` reflects whether a plugin client held a long-poll within the last 30 s.

### 4.2 `GET /exporter/state`

The CLI-side view used by `kwik exporter status`:

```json
{
  "protocol": 1,
  "server": { "pid": 42817, "port": 8790, "startedAt": "2026-10-06T09:50:12Z", "uptime_s": 42 },
  "photoshop": { "running": true, "plugin": "0.2.0", "photoshop": "25.9.0" },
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

### 5.2 Enqueue (CLI → server)

`POST /exporter/enqueue`

```json
{
  "verb": "export.images",
  "args": { "psds": ["page01.psd"], "selectionOnly": false },
  "id": "exp-0001",
  "wait": 120
}
```

* `id` is optional; the server assigns `cmd-<n>` when absent.
* `wait` is seconds. `wait > 0` blocks until the result arrives, then returns **200** with a
  Result (§5.4). `wait == 0` returns immediately with **202**:

```json
{ "protocol": 1, "id": "exp-0001", "verb": "export.images", "status": "queued" }
```

### 5.3 Result (plugin → server)

`POST /exporter/result`

```json
{
  "id": "cmd-0007",
  "ok": true,
  "log": ["page01.psd: 12 layers", "wrote assets/images/page01/…"],
  "data": { "images": 12, "thumbnails": 1 },
  "error": null
}
```

Failure uses `"ok": false` and `"error": { "code": "plugin_error", "message": "…" }`. An
unknown `id` is a `404`.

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

`status` ∈ `done | error | timeout | rejected | queued`.

---

## 6. Verbs

`args` and `data` are verb-specific. Every verb returns `data` (possibly `{}`) and may
return `log`. Arguments in **bold** are required.

| Verb | `args` | `data` | Panel action it replaces | Source |
|---|---|---|---|---|
| `ping` | — | `{pong, photoshop, documents}` | — | — |
| `project.status` | — | `{root, book, psds[], active_document, connected}` | — | — |
| `project.open` | **`root`** | `{root, book, psds[], history[]}` | Select Folder | `selectProjectFolderHandler` |
| `project.new` | **`dest`**, `orientation: landscape\|portrait`, `book`, `withSample` | `{root, book}` | Settings ▸ Create | `newProjectHandler` |
| `project.show` | `what: root\|book\|psd` | `{path}` | Show Folder | `shell.openPath` |
| `book.new` | **`name`** | `{book}` | New Book | `newBookHandler` |
| `book.select` | **`path`** | `{book}` | Select Book | `selectProjectBookHandler` |
| `psd.scan` | **`folder`** | `{psds:[{name, alias, selected}]}` | Select PSD | `selectPSDHandler` |
| `history.list` | — | `{entries[]}` | History tab | `readHistory` |
| `history.clear` | — | `{entries: []}` | — | `writeHistory` |
| `export.selections` | `selections[]`, `all`, `images`, `code`, `thumbnails`, `textRange` | `{pages, images, thumbnails, files[]}` | Publish ▸ popup | `publishSelectionsHandler` |
| `export.code` | `psds[]`, `skipScenes` | `{files[]}` | Export Code | `publishCodeHandler` |
| `export.images` | `psds[]`, `selectionOnly` | `{images, files[]}` | Export Images | `publishAssetsHandler` |
| `export.scenesIndex` | `selections[]`, `active` | `{index, main}` | (implied by Publish) | `publishScenesIndex` |
| `validate.layers` | `strict` | `{checked, issues:[{layer, kind, message}]}` | Validate Name & Opacity | `validateLayerNamesHandler` |
| `groups.list` | — | `{groups:[{name, parent, selected}]}` | Layer Groups ▸ Refresh | `loadUnmergedGroups` |
| `groups.unmerge` | **`groups[]`** | `{groups[]}` | Layer Groups ▸ Unmerge | `unmergeHandler` |
| `groups.cancel` | **`groups[]`** | `{groups[], removed}` | Layer Groups ▸ Cancel | `unmergeCancelHandler` |
| `safeArea.create` | `width=1920`, `height=1280` | `{name, bounds}` | Tools ▸ Create Safe Area | `createSafeArea` |
| `simulator.load` | `path` | `{launched, path}` | Load Simulator | `loadSimulatorHandler` |

Panel-only actions that are **not** verbs because they open a native picker
(`fs.getFolder()`, `fs.getFile()`) or spawn a modal dialog (`publishDialog.uxpShowModal`)
are modelled by the CLI supplying the path / the option flags directly.

---

## 7. Errors

Server responses use a stable shape:

```json
{ "protocol": 1, "error": { "code": "unknown_verb", "message": "export.all is not a verb", "hint": "…" } }
```

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `bad_request` | malformed JSON, missing required arg, bad type |
| 400 | `unknown_verb` | verb not in the catalog (§6) |
| 401 | `unauthorized` | missing/wrong token |
| 404 | `unknown_id` | `/exporter/result` for an id the server never issued |
| 405 | `method_not_allowed` | wrong verb on a known path |
| 409 | `no_plugin` | panel not connected (returned immediately when `wait == 0`) |
| 504 | `timeout` | the plugin did not answer within `wait` |
| 500 | `plugin_error` | forwarded from the plugin's `error` |

`kwik5-CLI` maps these to its own exit codes (SPEC §13): **11** Photoshop not found,
**12** exporter not connected, **3** the plugin rejected the command, **10** anything
unexpected.

---

## 8. Versioning

* `protocol` is an integer in every request and response. A server refuses a plugin whose
  `protocol` differs with `400 bad_request`; a plugin shows "update the plugin" instead of
  retrying.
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

## 10. The stub

`dev/rest-stub/server.ts` implements this document with **dummy data** so the plugin and the
CLI can be developed in parallel before either side talks to Photoshop. See
`dev/rest-stub/README.md`; the `.http` files under `dev/rest-stub/http/` are the executable
version of §4–§7.
