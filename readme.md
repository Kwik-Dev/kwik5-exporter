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
| `client.ts` | the two timers: heartbeat every 1 s, poll every 500 ms |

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
