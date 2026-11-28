# Contributing to the Kwik Exporter panel

## Set up

```bash
git clone https://github.com/Kwik-Dev/kwik5-exporter && cd kwik5-exporter
bun install
bun run build && bun run test:exporter
```

## Where things live

| path | what |
| --- | --- |
| `src/` | the panel: `App.tsx`, the Photoshop calls, `publishCode.ts` |
| `plugin/` | the UXP manifest and icon that wrap the bundle |
| `dev/` | the REST stub and the exporter tests (`bun run stub`, `bun run test:exporter`) |
| `PROTOCOL.md` | the mailbox contract; the CLI's `host/exporter.go` implements the other side |

## Rules that bite

* **Nothing in this repository may require Photoshop to build.** Only a round trip does, and that is
  manual.
* **Vendored trees keep their licences.** `typings-25.0/` (MIT, Adobe) and `cc-ext-uxp-types/`
  (Apache-2.0) are not ours to relicense; `readme.md` names them.
* **`patches/` is load-bearing.** `react-uxp-spectrum` is patched for props the typings lack; a bump
  that drops the patch is a build change, not a dependency bump.
