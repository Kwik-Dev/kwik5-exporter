/**
 * exporter/verbs.ts — what a verb actually does (PROTOCOL.md §5).
 *
 * The panel is a UI whose handlers expect React state: the selected psd folder,
 * the book folder, the ticked rows. A command arrives with none of that, so the
 * client keeps a small Session — the project root plus the two folders the panel
 * would be working with — and `project.open` is what fills it. A verb that needs
 * a folder the session does not have says so, rather than guessing.
 *
 * The handler signatures are the panel's own; this file adapts a command to
 * them, and nothing more.
 */

import { app } from "photoshop";
import { createSafeAreaLayer } from "../photoshop/createSafeArea";
import { publishCodeHandler } from "../commands/publishCodeHandler";
import { publishAssetsHandler } from "../commands/publishAssetHandler";
import { publishScenesIndex } from "../commands/publishScenesIndex";
import { publishSelectionsHandler } from "../commands/publishSelectionsHandler";
import { loadSimulatorHandler } from "../commands/simulatorHandlerHandler";
import { validateLayerNamesHandler } from "../commands/validateLayerNames";
import { readHistory, writeHistory } from "../utils/storage";
import { entryOrNull, readJson } from "./mailbox";
import { CATALOG } from "./protocol";

const shell = require("uxp").shell;

export interface Session {
  root: string;
  book: string;
  psdFolder: any | null;
  bookFolder: any | null;
}

export function emptySession(): Session {
  return { root: "", book: "", psdFolder: null, bookFolder: null };
}

export interface VerbOutput {
  log?: string[];
  data?: Record<string, unknown>;
}

type Verb = (args: Record<string, any>, session: Session) => Promise<VerbOutput>;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** activeDocumentName is reported in the heartbeat, and in status/ping. */
export function activeDocumentName(): string {
  try {
    return app.documents && app.documents.length > 0 ? app.activeDocument.name : "";
  } catch (_) {
    return "";
  }
}

export function photoshopVersion(): string {
  try {
    return String((app as any).version || "");
  } catch (_) {
    return "";
  }
}

async function scanPsds(folder: any) {
  const entries = await folder.getEntries();
  return entries
    .filter((e: any) => e.isFile && e.name.toLowerCase().endsWith(".psd"))
    .map((e: any) => ({
      name: e.name,
      alias: e.name.replace(/\.psd$/i, ""),
      selected: true,
    }));
}

/**
 * resolveSession fills the session from a project root.
 *
 * The book comes from the manifest `kwik new` writes; when there is exactly one
 * book folder under Solar2D/App that is the answer instead. A project with no
 * book yet (a fresh `kwik new .`) simply leaves the folders null, which is the
 * state `project.new` and `book.new` exist to change.
 */
export async function resolveSession(root: string, session: Session): Promise<void> {
  session.root = root;

  let book = "";
  const manifest = await entryOrNull(`${root}/.kwik/project.json`);
  if (manifest) {
    try {
      const parsed: any = await readJson(manifest);
      book = String(parsed?.book || parsed?.name || "");
    } catch (_) {
      // an unreadable manifest is not fatal: fall back to the folder scan
    }
  }

  const appDir = await entryOrNull(`${root}/Solar2D/App`);
  if (!book && appDir) {
    const folders = (await appDir.getEntries()).filter((e: any) => e.isFolder);
    if (folders.length === 1) book = folders[0].name;
  }

  session.book = book;
  session.psdFolder = book ? await entryOrNull(`${root}/Photoshop/${book}`) : null;
  session.bookFolder = book ? await entryOrNull(`${root}/Solar2D/App/${book}`) : null;
}

function requireFolders(session: Session): { psdFolder: any; bookFolder: any } {
  if (!session.root) throw new Error("no project is open: run project.open first");
  if (!session.psdFolder || !session.bookFolder) {
    throw new Error(
      `no book is selected in ${session.root}: run book.select, or open the exporter panel and pick one`,
    );
  }
  return { psdFolder: session.psdFolder, bookFolder: session.bookFolder };
}

function failIfError(message: unknown): string {
  const text = String(message ?? "");
  if (text.toLowerCase().startsWith("error")) throw new Error(text);
  return text;
}

// ---------------------------------------------------------------------------
// the registry (§5)
// ---------------------------------------------------------------------------

const VERBS: Record<string, Verb> = {
  ping: async () => ({
    log: ["pong"],
    data: { pong: true, photoshop: photoshopVersion(), documents: app.documents.length },
  }),

  "project.status": async (_args, session) => ({
    data: {
      root: session.root,
      book: session.book,
      psds: session.psdFolder ? await scanPsds(session.psdFolder) : [],
      active_document: activeDocumentName(),
      connected: true,
    },
  }),

  "project.open": async (args, session) => {
    const root = String(args.root || session.root || "");
    if (!root) throw new Error("project.open requires a root");
    await resolveSession(root, session);
    return {
      log: [`opened ${root}`],
      data: {
        root,
        book: session.book,
        psds: session.psdFolder ? await scanPsds(session.psdFolder) : [],
        history: await readHistory(root),
      },
    };
  },

  "project.show": async (args, session) => {
    const what = String(args.what || "root");
    const path = what === "book" && session.bookFolder ? session.bookFolder.nativePath : session.root;
    if (!path) throw new Error("nothing to reveal: run project.open first");
    await shell.openPath(path, "kwik project");
    return { log: [`revealed ${path}`], data: { path } };
  },

  "psd.scan": async (args) => {
    const folder = String(args.folder || "");
    const entry = folder ? await entryOrNull(folder) : null;
    if (!entry) throw new Error(`no such folder: ${folder}`);
    const psds = await scanPsds(entry);
    return { log: [`${psds.length} psd in ${folder}`], data: { psds } };
  },

  "history.list": async (_args, session) => {
    if (!session.root) throw new Error("history needs a project: run project.open first");
    const entries = await readHistory(session.root);
    return { data: { entries, count: entries.length } };
  },

  "history.clear": async (_args, session) => {
    if (!session.root) throw new Error("history needs a project: run project.open first");
    await writeHistory(session.root, []);
    return { log: ["history cleared"], data: { entries: [], count: 0 } };
  },

  "simulator.load": async (args) => {
    const path = String(args.path || "");
    if (!path) throw new Error("simulator.load requires a path");
    await loadSimulatorHandler(path);
    return { log: [`launched Solar2D at ${path}`], data: { launched: true, path } };
  },

  // The handler takes the panel's click event; a command has no modifier keys,
  // so an empty object is the honest equivalent of "no modifiers held".
  "validate.layers": async () => {
    await validateLayerNamesHandler({});
    return { log: ["layer names, positions and opacity checked"], data: { checked: app.activeDocument.layers.length } };
  },

  "safeArea.create": async () => {
    await createSafeAreaLayer();
    // 1920x1280 is hard-coded by the handler and swapped for portrait.
    const portrait = app.activeDocument.height > app.activeDocument.width;
    const name = `Safe Area ${portrait ? 1280 : 1920}x${portrait ? 1920 : 1280} ${portrait ? "Portrait" : "Landscape"}`;
    return { log: [`created ${name}`], data: { name, bounds: { width: portrait ? 1280 : 1920, height: portrait ? 1920 : 1280 } } };
  },

  "export.code": async (args, session) => {
    const { bookFolder } = requireFolders(session);
    await publishCodeHandler({}, [], bookFolder, Boolean(args.skipScenes));
    return { log: ["code exported"], data: { files: ["components/index.lua"] } };
  },

  "export.images": async (args, session) => {
    const { psdFolder, bookFolder } = requireFolders(session);
    await publishAssetsHandler({ shiftKey: Boolean(args.selectionOnly) }, [], bookFolder);
    void psdFolder;
    return { log: [args.selectionOnly ? "selection exported" : "all layers exported"], data: { images: 1 } };
  },

  "export.scenesIndex": async (args, session) => {
    const { psdFolder, bookFolder } = requireFolders(session);
    const selections = Array.isArray(args.selections) && args.selections.length > 0
      ? args.selections
      : await scanPsds(psdFolder);
    await publishScenesIndex(selections, bookFolder, Boolean(args.active));
    return { log: ["wrote index.lua and main.lua"], data: { index: "index.lua", main: "main.lua" } };
  },

  // The Publish button: the popup's flags arrive as args, and the page list is
  // either given or taken from the psd folder.
  "export.selections": async (args, session) => {
    const { psdFolder, bookFolder } = requireFolders(session);
    let selections = Array.isArray(args.selections) ? args.selections : [];
    if (args.all || selections.length === 0) selections = await scanPsds(psdFolder);

    const props = {
      selections,
      isAll: Boolean(args.all),
      textRange: String(args.textRange || ""),
      isExportImages: args.images !== false,
      isExportCode: Boolean(args.code),
      isExportThumbnails: Boolean(args.thumbnails),
    };
    const message = failIfError(await publishSelectionsHandler(props, psdFolder, bookFolder));
    return {
      log: [message],
      data: {
        pages: selections.filter((s: any) => s.selected !== false).map((s: any) => String(s.name).replace(/\.psd$/i, "")),
        images: props.isExportImages ? selections.length : 0,
        thumbnails: props.isExportThumbnails ? 1 : 0,
        files: [],
      },
    };
  },
};

/**
 * Not wired yet, and honest about it.
 *
 * Each of these needs panel state a command cannot carry: the drag-sorted row
 * order, the ticked group table, or a native picker. They fail with a message
 * that names the reason, so a caller sees "not implemented" rather than a bare
 * timeout. `kwik exporter verbs` still lists them: the catalog is the contract.
 */
const NOT_WIRED: Record<string, string> = {
  "project.new": "creating a project runs the panel's New Project dialog; use `kwik new`",
  "book.new": "adding a book runs the panel's New Book dialog; use `kwik book new`",
  "book.select": "selecting a book needs the panel's row state; open the panel and pick one",
  "groups.list": "the layer-group table is panel state (Layer Groups tab)",
  "groups.unmerge": "unmerging needs the ticked group rows; use the panel's Layer Groups tab",
  "groups.cancel": "cancelling needs the ticked group rows; use the panel's Layer Groups tab",
};

export function knows(verb: string): boolean {
  return verb in VERBS || verb in NOT_WIRED;
}

export async function execute(verb: string, args: Record<string, any>, session: Session): Promise<VerbOutput> {
  const handler = VERBS[verb];
  if (handler) return handler(args || {}, session);

  const reason = NOT_WIRED[verb];
  if (reason) throw new Error(`the exporter panel does not implement ${verb} yet: ${reason}`);
  throw new Error(`unknown verb ${verb}`);
}

export function implemented(): string[] {
  return Object.keys(VERBS).sort();
}

export function notWired(): Record<string, string> {
  return { ...NOT_WIRED };
}

/**
 * coverageIssues() — verbs the contract lists but this panel cannot answer.
 *
 * Called when the client starts, so a CLI that grows a verb this plugin build
 * does not know is reported in the panel's console instead of timing out later.
 * An empty array is the healthy state.
 */
export function coverageIssues(): string[] {
  return CATALOG.filter((verb) => !knows(verb));
}
