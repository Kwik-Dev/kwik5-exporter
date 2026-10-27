# Kwik Exporter protocol — v1

Two layers, one verb catalog:

| Layer | Between | Carrier | Defined in |
|---|---|---|---|
| **Mailbox** | kwik5-CLI ⇄ Kwik Exporter UXP panel | files under `<project>/.kwik/exporter/` | §2 |
| **HTTP API** | a user, agent or tool ⇄ kwik5-CLI | loopback REST | §3 |

The verbs, the command/result envelope and the error codes are **identical** in both
layers (§4–§6): the mailbox is how work reaches Photoshop, the HTTP API is how a person
or an agent reaches the CLI. `kwik5-CLI` will host a mirrored copy of this file beside
`SPEC.md §28` and `host/exporter.go` when that side lands.

Status: **draft, v1**. `dev/rest-stub/` is the stub; `test/http/exporter/` (in
`kwik5-CLI`) is the readable API reference.

---

## 1. Why a mailbox

A UXP plugin **cannot listen on a socket**: UXP exposes a WebSocket *client*, `fetch` and
`XHR` only, and hosting an HTTP server needs a C++ hybrid plugin. Two consequences decided
the design:

* the panel can only ever be a **client**, so the CLI must initiate;
* if that initiation is HTTP, the panel needs `network.domains` permission for loopback, a
  port, a bearer token and a discovery file — and it inherits UXP's localhost/ATS
  behaviour, which is version-dependent and has regressions.

A directory does none of that. The panel already has `localFileSystem: "fullAccess"`
(`plugin/manifest.json`), so it can read a command file and write a result file with no
network permission at all. **The mailbox is therefore the transport**, and **no
`network.domains` change is required**.

```
┌────────────────────────┐   .kwik/exporter/outbox/*.json   ┌──────────────────────────┐
│  kwik5-CLI             │ ───────────────────────────────▶ │  Kwik Exporter (UXP)     │
│  `kwik exporter …`     │                                  │  polls, executes, writes │
│  optional HTTP API     │ ◀─────────────────────────────── │                          │
└────────────────────────┘   .kwik/exporter/inbox/*.result  └──────────────────────────┘
        ▲
        │  REST (loopback)
        │
   user / agent / tool
```

There is no daemon requirement: any `kwik exporter export …` invocation can write an
outbox file and wait for the matching inbox file itself. `kwik exporter serve` exists only
to offer the HTTP API (§3) and to sweep stale files.

The panel only exists while its panel is open (`"loadEvent": "use"`), so **"the extension
is available" means "the plugin heartbeat is fresh"** (§2.4), not "we can reach it".

---

## 2. Mailbox layer (CLI ↔ plugin)

### 2.1 Layout

```
<project-root>/.kwik/exporter/
  outbox/
    cmd-0007.json          # a command, written by the CLI
  inbox/
    cmd-0007.result.json   # its result, written by the plugin
  plugin.json              # heartbeat + version, written by the plugin
```

`<project-root>` is the folder `kwik new` created — the one holding `.kwik/project.json`.
The plugin resolves it from the folder the user selected in the panel (its persisted
`persistent-project-folder` token), falling back to scanning upward for `.kwik/project.json`.
Both are plugin-side work, implemented in `src/exporter/mailbox.ts` (`resolveProjectRoot`).

### 2.2 Command file

`outbox/<id>.json`:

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

`id` is assigned by the CLI and is opaque to the panel; it must match
`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`, because it is both a file name and a URL path
segment (a dot segment would escape the mailbox). Ids are **single-use for the life of the
server session**; a reused id is refused rather than overwriting.

`deadline` is not the caller's patience: the CLI adds a grace window, and a `wait: 0`
command gets a **fire-and-forget horizon** (10 minutes by default) so a queued command is
never written already-expired. That matters because the sweep deletes past-deadline
commands: an `wait: 0` command whose deadline was "now" would be destroyed before a panel
ever polled, which is the whole point of the mode.

### 2.3 Result file

`inbox/<id>.result.json`:

```json
{
  "protocol": 1,
  "id": "cmd-0007",
  "ok": true,
  "status": "done",
  "log": ["page01.psd: 12 layers", "wrote assets/images/page01/…"],
  "data": { "images": 12, "thumbnails": 1 },
  "error": null,
  "finishedAt": "2026-10-06T09:50:44Z"
}
```

`status` ∈ `done | error | timeout` (§4.3). A failure is still a **result file** — never a
missing one. A panel is not required to send `protocol`, `verb` or `duration_ms`; the CLI
stamps them on read, so §4.2 holds for a minimal plugin:

```json
{ "protocol": 1, "id": "cmd-0007", "ok": false, "status": "error",
  "log": ["boom"], "data": {}, "error": { "code": "plugin_error", "message": "…" } }
```

### 2.4 Heartbeat

`plugin.json`, rewritten by the panel on every poll (~250 ms–1 s):

```json
{
  "protocol": 1,
  "plugin": "0.1.0",
  "photoshop": "25.9.0",
  "activeDocument": "page01.psd",
  "at": "2026-10-06T09:50:31Z"
}
```

`activeDocument` and `photoshop` are informational; the CLI only requires
`protocol`, `plugin` and `at`. There is no `pid`: UXP does not expose one, and a
fabricated value in a field the contract calls meaningful is worse than its
absence.

**A long verb starves the heartbeat.** The panel is one JS thread: while a verb
is running, the timer that rewrites `plugin.json` cannot fire, so `at` stops
advancing. An export that takes longer than 30 s therefore makes a live,
mid-export panel look *disconnected* to the CLI, and a **second** blocking
enqueue fails fast with `409 no_plugin` even though the panel is working.

`--wait 0` is the escape hatch today: it queues without requiring a fresh
heartbeat, so work can be handed over while an export runs. The durable fix is to
treat an unexpired outbox entry as evidence of liveness too, which would need a
contract change here rather than a patch in either client.

The CLI treats the plugin as **connected** when `at` is under 30 s old. A stale or missing
heartbeat is what "exporter not connected — open Window ▸ Extensions ▸ Kwik Exporter" means,
and it is what makes a blocking enqueue fail fast with `409 no_plugin` rather than sit in the
outbox (§6). `wait: 0` never fails this way: the command is written and left for the plugin.
A `protocol` mismatch here is how `kwik exporter status` reports "update the plugin": the
plugin keeps its heartbeat but refuses commands, so nothing is silently mis-executed.

### 2.5 Lifecycle and atomicity

1. CLI writes `outbox/<id>.json` to a temp name then **renames** it into place — the plugin
   must never observe a partial file. Same rule for results, in the other direction.
2. Plugin picks the **oldest** unconsumed command and executes it.
3. Plugin writes `inbox/<id>.result.json` (temp + rename), then deletes the outbox entry.
4. CLI reads the result, then deletes it.

Ordering in steps 3–4 is deliberate: the result is durable before the command disappears,
and the CLI deletes only what it has consumed. A plugin crash leaves the command in place —
retriable by hand, and never a lost result.

### 2.6 Stale sweeping

Deleting and counting are **separate operations**, because a read must not destroy mail: a
status endpoint that swept would eat a `wait: 0` command before the panel could poll it.

* **Counting** is what `status` does: it reports `queue.stale` (past deadline, no result)
  and never removes anything.
* **Deleting** happens in the two places that own the mailbox long enough to do it — the
  serving process sweeps at start and every 10 s, and every command the CLI sends sweeps
  once first. The rule is: commands past their `deadline` with no result, and results
  written more than `exporterResultGrace` ago (10 minutes) that nobody read.

The grace is deliberately unrelated to heartbeat freshness: 30 seconds of "is the panel
alive" has nothing to do with how long a client may take to fetch an answer. A client that
polls later than the grace gets `404 unknown_id`, which is why `kwik exporter result <id>`
is a read, not a wait.

---

## 3. HTTP API layer (user / agent ↔ CLI)

`kwik exporter serve` exposes a **loopback-only REST API** over the same verbs. It exists
so a person, an agent or a tool can drive the exporter and read state as JSON, instead of
shelling into the project directory.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/exporter/health` | liveness: protocol, CLI version, project |
| `GET` | `/exporter/status` | plugin heartbeat, queue depths, active document |
| `GET` | `/exporter/verbs` | the verb catalog with each verb's `args` (§5) |
| `POST` | `/exporter/enqueue` | run one verb: queues a command and (by default) waits for the result |
| `GET` | `/exporter/result/<id>` | fetch a result later, for `wait: 0` callers |

`OPTIONS` is answered `204` on every path.

**No authentication.** The server binds `127.0.0.1` and is a local development surface; a
token would only defend against a same-user process that can read the project directory
anyway. Do not expose the port. Bind address and port come from `kwik exporter serve
--port` (default `8790`); unlike the mailbox, the HTTP layer is entirely optional.

### 3.1 `GET /exporter/health`

```json
{ "protocol": 1, "cli": "0.8.0", "project": "/Users/me/GitHub/MyBook", "transport": "file" }
```

### 3.2 `GET /exporter/status`

```json
{
  "protocol": 1,
  "transport": "file",
  "project": { "root": "/Users/me/GitHub/MyBook", "book": "book01", "active_document": "page01.psd" },
  "plugin": { "connected": true, "plugin": "0.1.0", "photoshop": "25.9.0", "heartbeat_age_s": 1 },
  "queue": { "outbox": 0, "inbox": 0, "stale": 0, "completed": 3 },
  "photoshop": { "running": true }
}
```

### 3.3 `GET /exporter/verbs`

The §5 catalog, machine-readable, so a client can discover verbs and their arguments:

```json
{
  "protocol": 1,
  "verbs": [
    { "verb": "export.images",
      "args": { "psds": { "type": "array", "required": false, "advisory": true },
                "selectionOnly": { "type": "boolean", "required": false } },
      "data": ["images", "files"],
      "panel_action": "Export Images" }
  ]
}
```

### 3.4 `POST /exporter/enqueue`

```json
{ "protocol": 1, "verb": "export.images", "args": { "selectionOnly": false }, "wait": 120 }
```

* `protocol` is required; a mismatch is `400 protocol_mismatch`.
* `id` is optional; the CLI assigns one. It must match
  `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` and is single-use; anything else is `400
  bad_request` (it is a file name, so a dot segment would escape the mailbox).
* `wait` is seconds; absent or `0` answers `202` immediately (§3.6).
* `wait > 0` blocks and answers `200` with a Result (§4.2).

### 3.5 `GET /exporter/result/<id>`

Returns the stored Result for a `wait: 0` command, or `404 unknown_id` once it has been
read and reaped.

### 3.6 Accepted

```json
{ "protocol": 1, "id": "cmd-0007", "verb": "export.images", "status": "queued" }
```

---

## 4. Envelope (shared by both layers)

### 4.1 Command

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

### 4.2 Result

```json
{
  "protocol": 1,
  "id": "cmd-0007",
  "verb": "export.images",
  "ok": true,
  "status": "done",
  "duration_ms": 1234,
  "log": ["…"],
  "data": { "images": 12, "thumbnails": 1 },
  "error": null
}
```

### 4.3 `status`

**`status` ∈ `done | error | timeout`** — nothing else. A verb that ran and failed is a
Result with `status: "error"`, not an error response.

| `status` | meaning | `error.code` |
|---|---|---|
| `done` | the verb completed | `null` |
| `error` | the plugin rejected or failed the verb | `plugin_error` (or `bad_request`) |
| `timeout` | no result arrived before `deadline` | `timeout` |

`duration_ms` is measured wall time from enqueue to resolution. `queued` appears only in
the `202` body (§3.6) and in the mailbox sense of "an outbox file with no result yet".

---

## 5. Verbs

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
  and swaps to portrait from the active document, naming the layer
  `Safe Area <w>x<h> <Portrait|Landscape>`.
* `validate.layers` takes **no arguments** and returns `void`; the handler renames layers,
  moves out-of-bounds layers, and raises zero-opacity layers to 1. Its `data` is the
  server's summary of what changed, not something the plugin returns today.
* `history.*` carry `count` so "empty" is assertable without array-emptiness operators.
* `psd.scan` returns UXP `File` entries; `alias` is derived, and selection is panel state.
* `project.status` also carries `config`: the path of `kwik.json`, the panel's
  last-opened-folders file in its own data folder. The path is keyed by host
  version and install channel, so it cannot be derived from the project — the
  panel reports it rather than expecting a caller to guess. The file's schema and
  the two-way handshake are outside this mailbox contract; see the repository
  readme, "`kwik.json` — the last opened folders".
* `export.images` acts on the **active document**; `psds` only feeds the count message.
  `export.selections.textRange` is passed through but ignored (`// TODO props.textRange`).

Panel-only actions are **not** verbs: opening a native picker (`fs.getFolder()`) is a UI
interaction, so `project.open`, `book.select` and `psd.scan` take the resulting path
directly and the CLI never needs a dialog. The Publish settings popup **is** modelled, as
the option flags of `export.selections`.

---

## 6. Errors

HTTP responses use a stable shape:

```json
{ "protocol": 1, "error": { "code": "unknown_verb", "message": "export.all is not a verb", "hint": "…" } }
```

HTTP codes describe **request-level** outcomes. A verb that ran and failed is a `200`
Result with `status:"error"` (§4.3) — there is deliberately no `500`/`504`.

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `bad_request` | malformed JSON, missing/invalid arg, non-object `args` |
| 400 | `unknown_verb` | verb not in the catalog (§5) |
| 400 | `protocol_mismatch` | missing or wrong `protocol` |
| 404 | `unknown_id` | `/result/<id>` unknown, or already reaped |
| 404 | `unknown_path` | path outside the endpoint set |
| 405 | `method_not_allowed` | wrong method on a known path, including `/result/<id>` |
| 409 | `no_plugin` | a **blocking** (`wait > 0`) enqueue and the heartbeat is stale (§2.4) — checked *before* anything is written |
| 500 | `io_error` | the mailbox could not be read or written (disk, permissions) |

A refused request (400/409) never leaves a command in the outbox: the panel must not be
able to run work the caller was told was rejected.

In the **mailbox** layer the same codes appear inside a result file's `error`, except
`protocol_mismatch`, which is surfaced through the heartbeat (§2.4) because there is no
request to reject.

`kwik5-CLI` exit codes (SPEC §13):

| Outcome | CLI exit |
|---|---|
| `status:"done"` | 0 |
| `status:"error"` | 3 |
| `status:"timeout"`, or no fresh heartbeat | 12 |
| Photoshop not running at all | 11 |
| anything unexpected | 10 |

---

## 7. Versioning

* `protocol` is an integer in every command, result and heartbeat.
* `plugin` is the UXP bundle version (`plugin/manifest.json` → `version`).
* A mismatch is reported, never silently tolerated: HTTP → `400 protocol_mismatch`; mailbox
  → the plugin stops consuming outbox entries and says so in its heartbeat.
* Additive changes (a new verb, a new `data` field) do **not** bump `protocol`. Removing or
  re-typing an existing field does.

---

## 8. Stub and tests

* `dev/rest-stub/` — a stub that serves the HTTP API and simulates a plugin consuming the
  mailbox, so both layers can be exercised with no Photoshop and no CLI.
* `test/http/exporter/` (in `kwik5-CLI`) — the **readable API reference**: one `.http` file
  per endpoint, plus one request per verb showing its params. These are documentation first
  and runnable second.
