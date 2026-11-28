# Kwik Exporter

The Photoshop UXP panel that drives a Kwik book build: it walks a `.psd`, exports
layers and images, renders the Solar2D `components/`/`models/` Lua, and keeps the
project's `index.lua` in step.

* Plugin id / version: `com.kwiksher.kwik5.exporter` / `0.1.0` (`plugin/manifest.json`)
* Ships as a `.ccx`; `kwik5-CLI` downloads the published copy into a project's `UXP/`
* Wire contract with the CLI: **[`PROTOCOL.md`](./PROTOCOL.md)**
* Source layout: `src/` (panel + Photoshop work), `plugin/` (manifest, icons, the
  generated `base-proj/` bundle), `dev/rest-stub/` (offline protocol tests)

## Build

```bash
bun install                 # also runs patch-package (see patches/)
./copy_photoshop.sh         # materialise plugin/kwik/base-proj/ …
./copy_solar2d.sh           # … from ~/GitHub/kwik5-project-template
bun run build               # webpack → dist/, then copies plugin/kwik/** into dist/kwik
```

`plugin/kwik/base-proj/` is **generated and gitignored** (~67 MiB). A fresh clone
must run the two `copy_*.sh` scripts before building; `npm run build` fails loudly
if it is missing (`scripts/check-base-proj.mjs`) because webpack would otherwise
happily ship a bundle without it.

The copy scripts read a sibling checkout of `kwik5-project-template`
(`~/GitHub/kwik5-project-template` by default). Override with
`KWIK5_TEMPLATE_DIR`, `KWIK5_TEMPLATE_SOLAR2D` or `KWIK5_TEMPLATE_RESOURCE_DIR`.

## Run

Load `dist/` with the Adobe UXP Developer Tool — **Add Plugin** → the
`dist/manifest.json` → **Load** — then open **Plugins ▸ Kwik Exporter**. To test
what a user gets, use UDT's **Package** action to produce a `.ccx` and
double-click it; there is no packer in this repo, and the `.ccx` sitting in the
repo root predates `src/exporter/`, so do not install that one.

The end-to-end procedure, including the failure paths, is
`kwik5-CLI/docs/EXPORTER-TESTING.md`.

## Driving the panel from the CLI (the mailbox)

`kwik5-CLI`'s `kwik exporter …` commands drive this panel through a **mailbox**:
the CLI writes a command file into the open project's `.kwik/exporter/outbox/`
and the panel answers in `inbox/`. No socket, no port, no network permission —
a UXP plugin cannot listen, and a directory needs no permission at all. The wire
contract is [`PROTOCOL.md`](./PROTOCOL.md).

`src/exporter/` implements the panel's half:

| File | What it does |
|---|---|
| `protocol.ts` | the pure decision logic (envelope, command selection, id rule) — no UXP imports, so it is tested headlessly |
| `mailbox.ts` | the file I/O: temp-file-then-rename writes, reading the outbox, the heartbeat |
| `verbs.ts` | what each verb does, adapted onto the panel's existing handlers |
| `client.ts` | the three timers: heartbeat every 1 s, poll every 500 ms, config watch every 2 s |
| `config.ts` | `kwik.json` — the last opened folders, in the plugin's data folder |
| `photoshop/psdThumbnail.ts` | the preview embedded in a .psd (pure parser, tested headlessly) |
| `photoshop/psdThumbnails.ts` | reading it, caching it, and handing out an `<img src>` |

It starts when the panel knows its project folder (`src/App.tsx`) and stops on
plugin unload. A command past its deadline is skipped: the CLI has already
reported that timeout, so running it would be work nobody is waiting for.

**It resumes after a reload.** There is no UXP refresh entrypoint to hook —
Photoshop defines no custom entrypoints — but a UDT reload is just unload + load,
so `plugin.create()` runs again. That and `PanelController.show()` both call
`startFromPersisted()`, which picks up the root the client last polled, remembered
in `localStorage` under `kwik-exporter-root` (including a root set by
`project.open`). A reload therefore needs no re-opening, and the CLI keeps working
with the panel closed — which is the point of a mailbox.

## `kwik.json` — the last opened folders

The exporter keeps the three folders a session needs — project root, Photoshop
(`psdFolder`) and Solar2D book (`bookFolder` / `book`) — in a file another
process can read *and write*:

```
plugin-data:/kwik.json
# macOS   ~/Library/Application Support/Adobe/UXP/PluginsStorage/PHSP/<ver>/<channel>/com.kwiksher.kwik5.exporter/PluginData/kwik.json
# Windows %APPDATA%\Adobe\UXP\PluginsStorage\PHSP\<ver>\<channel>\com.kwiksher.kwik5.exporter\PluginData\kwik.json
```

`<channel>` is `Developer` for a UDT load and `External` for a marketplace
install. The panel prints the exact path once, on the first start, and
`project.status` reports it as `data.config` — neither path is guessable, because
both are keyed by host version.

```json
{
  "version": 1,
  "updatedAt": "2026-10-27T14:11:00.000Z",
  "root": "/Users/me/GitHub/MyBook",
  "psdFolder": "/Users/me/GitHub/MyBook/Photoshop/book01",
  "book": "book01",
  "bookFolder": "/Users/me/GitHub/MyBook/Solar2D/App/book01"
}
```

**Writing it is optional and minimal.** Only `root` is needed — the other three
are derived from it, and can be omitted:

```json
{ "root": "/Users/me/GitHub/MyBook" }
```

Relative paths are refused (they would resolve against Photoshop's working
directory, not the project), a missing `version` is fine, unknown keys are
preserved on write, and an unknown version still reads the fields it knows. A
UTF-8 BOM is stripped before parsing — PowerShell 5.1 and Notepad both write one,
and Windows machines are where this file is most likely to be created by hand.
Do not confuse it with `kwikconfig.json`, which is the panel's per-psd-folder
`{output, ignored}` file and lives next to the pages.

**Both directions are live:**

- the panel writes it on every start and after every command that moved the
  session (so `project.open`, `psd.scan`, `book.select` survive a reload *and*
  are visible to a process reading the file);
- the panel re-reads it every 2 s. A different `root` restarts the client on that
  project; the same root with different folders is a session update. Either way
  the panel's own React state follows, so a process that writes the file first
  leaves the user on a working panel — no picker, no reload.

Precedence at startup is `kwik.json`, then the older `localStorage` memories
(`kwik-exporter-root`, `persistent-project-folder`, `persistent-psd-folder`,
`persistent-project-book-folder`), which are still written for older builds. A
path in either that no longer exists falls through to the picker rather than
being trusted into an entry that would throw on first use.

**Which root wins after a reload.** `plugin.create()` resumes the remembered
root; if the panel re-mounts, its own chosen folder takes over. That is
deliberate: the picker is the user's selection and the panel must stay the source
of truth for what it displays, so `project.open` moves the session rather than
changing a preference. Keep the panel on the root you want to work on.

**Mind the 300 ms budget.** From manifest v5, `panels.create`, `panels.show` and
`panels.hide` have a 300 ms timeout, so the resume is fire-and-forget: never
awaited inside a lifecycle hook.

**Implemented today:** `ping`, `project.status`, `project.open`, `project.show`,
`psd.scan`, `history.list`, `history.clear`, `simulator.load`, `validate.layers`,
`safeArea.create`, `export.code`, `export.images`, `export.scenesIndex`,
`export.selections`, `project.new`, `book.new`, `book.select`, `groups.list`,
`groups.unmerge`, `groups.cancel` — run `project.open` first, which resolves the
book and both folders from the project root.

**All twenty act.** Three needed the panel's own code to cooperate: `newProjectHandler`
and `newBookHandler` ended in an `alert("Done")`, a modal a command cannot dismiss,
so they now take `{ notify: false }`; and `book.select` / `psd.scan` take a path
instead of opening the panel's native picker, setting the working folders the way
the panel's Open button and History tab do. The panel itself is unchanged — it
still alerts, and still opens pickers.

## PSD thumbnails in "Photoshop Files"

Every row in the panel's file list carries a preview of the page it will export.
The image comes from the first of these that exists, and the row draws a
placeholder if none do:

1. the thumbnail **embedded in the .psd** (image resource 1036 as JPEG, or the
   legacy 1033 as BGR pixels) — free for any file Photoshop itself saved;
2. `thumbnail.jpg`, then `thumbnail.png` **next to the page** (`p1.psd` → `p1/`),
   which the book pipeline writes with `Scripts/psd_thumbnails.py`;
3. `art/bg-large.png`, then `art/bg.png` in the same folder — the plates.

Step 2 exists because a PSD written by `psd-tools` carries only an ICC profile: a
generated book has no embedded thumbnails at all, so without it every row would be
a placeholder.

Two properties matter and are deliberate:

* **No Photoshop round-trip.** Nothing is opened, so no document is created, no
  `executeAsModal` is entered, and the user's unsaved work is never disturbed.
* **One whole-file read per PSD, once.** UXP's `File.read` has no offset option,
  so even the embedded thumbnail costs a full read (~20 MB here). Loads are
  sequential and cached by `(path, size, mtime)`, so a re-render or a toast does
  not re-read the list; an edit invalidates by mtime. Files over 128 MB are
  skipped rather than allowed to stall the panel.

Blobs are handed to the `<img>` through `URL.createObjectURL` (UXP's documented
path for images), with a base64 data URL as the fallback; object URLs are revoked
when a page is regenerated and when the plugin is destroyed.

**Note the name.** The panel's per-psd-folder `kwikconfig.json` is a different
file; this section is about the picture, not the config.

## Protocol stub and tests

The REST transport between the panel and `kwik5-CLI` (`kwik exporter …`) is
specified in [`PROTOCOL.md`](./PROTOCOL.md). A stub implementing it with dummy
data runs the contract offline — no Photoshop, no CLI:

```bash
bun run stub            # serves the HTTP API layer against a simulated mailbox
bun run stub --mailbox /tmp/kwik-mb   # or drive a real outbox/inbox
bun run test:exporter   # the panel's pure protocol logic (headless, bun test)
```

See [`dev/rest-stub/README.md`](./dev/rest-stub/README.md) for what is and is not
portable to a real server.

## Notes

* `patches/react-uxp-spectrum+0.1.10.patch` is required (it adds the `autofocus`/
  `style`/`multiple`/`key` props the vendored typings lack) and is applied by the
  `postinstall` hook. `patches_backup/` is a stale manual backup.
* `typings-25.0/` is currently unreferenced (`tsconfig.json` has it commented out
  while `@types/photoshop` is a dependency) — one of the two should go.
* `cc-ext-uxp-types/` is a vendored copy of `@adobe/cc-ext-uxp-types@7.3.1`.

## Licence

MIT — see [`LICENSE`](LICENSE). The exporter is free and open source: it is the Photoshop half of
an OSS toolchain (D2), not a paid product.

Vendored, with their own licence files kept in place:

* `typings-25.0/` — Adobe XD typings, MIT (`typings-25.0/LICENSE`).
* `cc-ext-uxp-types/` — `@adobe/cc-ext-uxp-types@7.3.1`, Apache-2.0 (`cc-ext-uxp-types/LICENSE`).

## Documentation

The manual is [`Kwik-Dev/kwik5-document`](https://github.com/Kwik-Dev/kwik5-document) — install, the
first book, the layer rules, troubleshooting. `PROTOCOL.md` is the wire contract between this panel
and the CLI: a mailbox under `<project>/.kwik/exporter/` plus a heartbeat, so no socket and no
`network.domains` permission.

## Build and test

```bash
bun install            # postinstall runs patch-package against the vendored Adobe typings
bun run build          # → dist/  (the panel)
bun run test:exporter  # the exporter test suite
```

Node is not required; the project builds and tests with [bun](https://bun.sh). A real round trip needs
Photoshop plus the [UXP Developer Tool](https://developer.adobe.com/photoshop/uxp/) — CI cannot do
that part, and the PR says so when it could not be checked.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).
Questions about *using* Kwik belong in the manual: https://github.com/Kwik-Dev/kwik5-document. A vulnerability goes
to [`SECURITY.md`](SECURITY.md), never to a public issue.

## Licence

MIT — see [`LICENSE`](LICENSE). Everything the customer runs is free and open source (D2). The paid
product is **Kwik Cloud**: GPU time and the credit ledger, the one part a laptop cannot fake (D3).
