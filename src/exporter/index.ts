/**
 * exporter — the panel's side of the kwik CLI exporter protocol.
 *
 * `kwik exporter …` writes a command file into the open project's mailbox; this
 * module polls for it, runs it, and writes the answer back. Nothing here opens a
 * socket: a UXP plugin cannot listen, and a directory needs no network
 * permission at all (PROTOCOL.md §1).
 *
 * Wiring: start() when the panel knows its project folder, stop() when it goes
 * away. See src/App.tsx.
 */

export {
  start,
  stop,
  setRoot,
  pollOnce,
  running,
  currentSession,
  startFromPersisted,
  sessionForRoot,
  readKwikConfig,
  PLUGIN_VERSION,
  ExporterEvents,
} from "./client";
export { CONFIG_FILE, CONFIG_VERSION, parseConfig, applyConfig, configSignature, emptyConfig, KwikConfig } from "./protocol";
export { configPath, readConfig, saveConfig } from "./config";
export { entryOrNull } from "./mailbox";
export { implemented, notWired, coverageIssues, activeDocumentName, photoshopVersion } from "./verbs";
export { PROTOCOL, mailboxPaths, resultFileName } from "./protocol";
