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
import { loadUnmergedGroups, unmergeCancelHandler, unmergeHandler } from "../commands/groupsHandler";
import { validateLayerNamesHandler } from "../commands/validateLayerNames";
import { newBookHandler, newProjectHandler } from "../commands/newProjectHandler";
import { getKwikConfig } from "../commands/selectPSDHandler";
import { readHistory, writeHistory } from "../utils/storage";
import { ensureFolder, entryOrNull, readJson } from "./mailbox";
import { CATALOG } from "./protocol";
import { configPath } from "./config";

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

/**
 * photoshopVersion() -> the host app's version, or "" when it cannot be read.
 *
 * Photoshop's DOM has no `app.version` in this API version — asking for it
 * returned an empty string in a live run — so the host descriptor is tried
 * first. Nothing depends on it: the heartbeat omits the key rather than
 * publishing an empty one, because a field with no value reads as a broken
 * value.
 */
export function photoshopVersion(): string {
  try {
    const uxp = require("uxp");
    if (uxp && uxp.host && uxp.host.version) return String(uxp.host.version);
  } catch (_) {
    // not available: fall through
  }
  try {
    const anyApp = app as any;
    if (anyApp.version) return String(anyApp.version);
  } catch (_) {
    // not available
  }
  return "";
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

/**
 * requireFolders — the folders a verb actually needs, and no more.
 *
 * Asking for both everywhere was wrong: `export.images` works on the active
 * document and only needs the book, and requiring a psd folder it never reads
 * made it fail for projects without one.
 */
function requireFolders(
  session: Session,
  needed: Array<"psdFolder" | "bookFolder"> = ["psdFolder", "bookFolder"],
): { psdFolder: any; bookFolder: any } {
  if (!session.root) throw new Error("no project is open: run project.open first");
  const missing = needed.filter((key) => !session[key]);
  if (missing.length > 0) {
    throw new Error(
      `no ${missing.join(" and ")} in ${session.root}: run book.select, or open the exporter panel and pick one`,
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
      // Where kwik.json lives. A caller outside Photoshop cannot derive this
      // (it is keyed by host version and install channel), and it is the file
      // that says which folders this panel is on without asking it anything.
      config: await configPath().catch(() => ""),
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

  // The panel's Open button *is* this: choosing a folder scans it and makes it
  // the working folder. The History tab lists psd folder paths, so the same verb
  // opens a history entry — which is why it sets the session instead of only
  // listing.
  "psd.scan": async (args, session) => {
    const folder = String(args.folder || "");
    const entry = folder ? await entryOrNull(folder) : null;
    if (!entry) throw new Error(`no such folder: ${folder}`);

    // kwikconfig.json filters the list and ties the folder to its book; that is
    // how the panel's own selectPSDs and initBookFolder find it too.
    const config: any = await getKwikConfig(entry);
    const ignored: string[] = Array.isArray(config && config.ignored)
      ? config.ignored.map((i: any) => (typeof i === "string" ? i : i && i.name)).filter(Boolean)
      : [];
    const psds = (await scanPsds(entry)).filter((p) => ignored.indexOf(p.name) === -1);

    session.psdFolder = entry;

    if (config && config.output && session.root) {
      const rel = String(config.output);
      const bookPath = rel.startsWith("/") ? rel : `${session.root}/${rel.replace(/^\/+/, "")}`;
      const bookFolder = await entryOrNull(bookPath);
      if (bookFolder) {
        session.bookFolder = bookFolder;
        session.book = bookFolder.name;
      }
    }

    return {
      log: [`${psds.length} psd in ${folder}${session.book ? ` (book ${session.book})` : ""}`],
      data: { psds, book: session.book, ignored },
    };
  },

  // Solar2D Project ▸ Select Book, by path instead of a picker. The psd folder
  // is derived the same way project.open derives it, so one verb is enough to
  // start exporting.
  "book.select": async (args, session) => {
    const path = String(args.path || "");
    const entry = path ? await entryOrNull(path) : null;
    if (!entry) throw new Error(`no such book folder: ${path}`);

    session.bookFolder = entry;
    session.book = entry.name;

    if (session.root) {
      const psd = await entryOrNull(`${session.root}/Photoshop/${entry.name}`);
      if (psd) session.psdFolder = psd;
    }

    return {
      log: [`selected book ${entry.name}`],
      data: { book: entry.name, psd_folder: session.psdFolder ? session.psdFolder.nativePath : "" },
    };
  },

  // Settings ▸ New Project ▸ Create. The picker lives in the panel, not in the
  // handler, so a dest path is all it needs — but the handler ends in a modal
  // alert, which a command cannot dismiss, hence the quiet option.
  "project.new": async (args, session) => {
    const dest = String(args.dest || "");
    if (!dest) throw new Error("project.new requires a dest");
    const book = String(args.book || "book");

    const folder = await ensureFolder(dest);
    await newProjectHandler(folder, String(args.orientation || "landscape"), book, args.withSample === true, {
      notify: false,
    });
    await resolveSession(dest, session);

    return { log: [`created ${book} in ${dest}`], data: { root: dest, book } };
  },

  // Settings ▸ New Book, against the open project.
  "book.new": async (args, session) => {
    const name = String(args.name || "");
    if (!name) throw new Error("book.new requires a name");
    if (!session.root) throw new Error("book.new needs a project: run project.open first");

    const root = await entryOrNull(session.root);
    if (!root) throw new Error(`no such project folder: ${session.root}`);

    await newBookHandler(root, name, { notify: false });

    const bookFolder = await entryOrNull(`${session.root}/Solar2D/App/${name}`);
    if (bookFolder) {
      session.bookFolder = bookFolder;
      session.book = name;
    }

    return { log: [`created book ${name}`], data: { book: name } };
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

  // The page list matters: publishCodeHandler feeds it straight to
  // publishScenesIndex, which rewrites index.lua from it. Passing [] (the
  // obvious "we have no selections" move) would blank the book's index.
  "export.code": async (args, session) => {
    const { psdFolder, bookFolder } = requireFolders(session, ["bookFolder", "psdFolder"]);
    const psds = Array.isArray(args.psds) && args.psds.length > 0 ? args.psds : await scanPsds(psdFolder);
    await publishCodeHandler({}, psds, bookFolder, args.skipScenes === true);
    return { log: [`code exported for ${psds.length} page(s)`], data: { files: [] } };
  },

  // Works on the active document, so it needs no psd folder: asking for one
  // made this verb fail in projects that have none.
  "export.images": async (args, session) => {
    const { bookFolder } = requireFolders(session, ["bookFolder"]);
    await publishAssetsHandler({ shiftKey: args.selectionOnly === true }, [], bookFolder);
    return {
      log: [args.selectionOnly ? "selected layers exported" : "all layers exported"],
      data: { images: 1, files: [] },
    };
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

    // `images` defaults OFF: the CLI refuses to guess what a Publish click
    // meant, so a command that did not ask for images does not get them.
    const props = {
      selections,
      isAll: args.all === true,
      textRange: String(args.textRange || ""),
      isExportImages: args.images === true,
      isExportCode: args.code === true,
      isExportThumbnails: args.thumbnails === true,
    };

    // Mirror the handler's own filter exactly, so the counts describe the pages
    // it actually processed rather than a different set (it drops rows whose
    // `selected` is not truthy unless `isAll`).
    const chosen = selections.filter((s: any) => s.selected);
    const processed = chosen.length === 0 && props.isAll ? selections : chosen;

    const message = failIfError(await publishSelectionsHandler(props, psdFolder, bookFolder));
    return {
      log: [message],
      data: {
        pages: processed.map((s: any) => String(s.name).replace(/\.psd$/i, "")),
        // Pages whose images were exported. The exact PNG count depends on the
        // layer tree and is not known here; one exportDocumentAsPng runs per page.
        images: props.isExportImages ? processed.length : 0,
        thumbnails: props.isExportThumbnails ? processed.length : 0,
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
const GROUP_VERBS: Record<string, Verb> = {
  // The handlers derive everything from the active document and the book folder,
  // and only *hand* the rows to a callback — which can be a collector. So these
  // need no tab state after all.
  "groups.list": async (_args, session) => {
    const { bookFolder } = requireFolders(session, ["bookFolder"]);
    const groups: any[] = [];
    await loadUnmergedGroups(bookFolder, (rows: any[]) => groups.push(...(rows || [])));
    return { data: { groups } };
  },

  "groups.unmerge": async (_args, session) => {
    const { bookFolder } = requireFolders(session, ["bookFolder"]);
    const groups: any[] = [];
    await unmergeHandler({ bookFolder, setGroups: (rows: any[]) => groups.push(...(rows || [])) });
    return { log: ["unmerged"], data: { groups } };
  },

  "groups.cancel": async (args, session) => {
    const { bookFolder } = requireFolders(session, ["bookFolder"]);
    const groups = Array.isArray(args.groups) ? args.groups : [];
    if (groups.length === 0) throw new Error("groups.cancel requires groups");

    // unmergeCancelHandler does read the ticked rows, and §5 defines this verb's
    // args as exactly that list — so the command carries what the panel's tab
    // would have supplied.
    await unmergeCancelHandler({ groups, bookFolder, setGroups: () => {} });
    const removed = groups.filter((g: any) => g.selected).length;
    return { log: [`cancelled ${removed} group(s)`], data: { groups: [], removed } };
  },
};

Object.assign(VERBS, GROUP_VERBS);

/**
 * The verbs that cannot act, and why — empty, and kept so it stays that way.
 *
 * Every catalog verb now does something. Three were once listed here: the two
 * `*.new` verbs (their handlers ended in a modal alert a command cannot dismiss)
 * and `book.select` (it only ever opened a native picker). The alert is optional
 * now and the picker is the panel's business, so all three act.
 *
 * Anything that has to be excluded belongs here with a reason, and
 * `kwik exporter verbs` will still list it — the catalog is the contract.
 */
const NOT_WIRED: Record<string, string> = {};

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
