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

Load `dist/` with the Adobe UXP Developer Tool (or pack a `.ccx` and double-click
it), then open **Window ▸ Extensions (legacy) ▸ Kwik Exporter**.

## Protocol stub and tests

The REST transport between the panel and `kwik5-CLI` (`kwik exporter …`) is
specified in [`PROTOCOL.md`](./PROTOCOL.md). A stub implementing it with dummy
data runs the contract offline — no Photoshop, no CLI:

```bash
bun run stub                # synthetic plugin, answers enqueues itself
bun run stub:manual         # drive /next + /result by hand
bun run test:http           # the whole .http suite, fresh stub per mode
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
