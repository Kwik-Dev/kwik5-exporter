/**
 * dev/exporter-tests/config-io.test.ts — kwik.json's read-modify-write.
 *
 * config.ts is the only exporter module that both another process and the panel
 * write to, so the cases that matter are the shared-file ones: keys this build
 * does not know about must survive a write, a half-written file must not be
 * read as a config, and a failed write must not be remembered as successful.
 *
 * UXP is faked (a Folder with a Map in it) rather than mocked per-call: the point
 * is the merge and the file protocol, not the storage API.
 */

import { afterEach, beforeAll, describe, expect, mock, test } from "bun:test";

class FakeFile {
  isFile = true;
  isFolder = false;
  text = "";
  constructor(public name: string, public folder: FakeFolder) {
    void this.name;
    void this.folder;
  }
  async read(): Promise<string> {
    return this.text;
  }
  async write(text: string): Promise<void> {
    this.text = text;
  }
}

class FakeFolder {
  isFolder = true;
  isFile = false;
  entries = new Map<string, FakeFile>();
  /** Makes the atomic rename fail, which is how a real write failure surfaces. */
  failRename = false;
  constructor(public nativePath: string) {}
  async getEntries(): Promise<FakeFile[]> {
    return [...this.entries.values()];
  }
  async getEntry(name: string): Promise<FakeFile> {
    const entry = this.entries.get(name);
    if (!entry) throw new Error(`ReferenceError: ${name} is not defined`);
    return entry;
  }
  async createFile(name: string, options: { overwrite?: boolean } = {}): Promise<FakeFile> {
    const existing = this.entries.get(name);
    if (existing && !options.overwrite) throw new Error(`${name} exists`);
    return new FakeFile(name, this);
  }
  async renameEntry(file: FakeFile, name: string, options: { overwrite?: boolean } = {}): Promise<void> {
    if (this.failRename) throw new Error("EACCES: permission denied");
    if (this.entries.has(name) && !options.overwrite) throw new Error(`${name} exists`);
    this.entries.set(name, file);
  }
}

const dataFolder = new FakeFolder("/fake/PluginData");
let failWrites = false;

beforeAll(() => {
  mock.module("uxp", () => ({
    storage: {
      localFileSystem: {
        getDataFolder: async () => {
          if (failWrites) {
            // a host without a data folder, or a read-only one
            throw new Error("no data folder");
          }
          return dataFolder;
        },
      },
    },
  }));
});

afterEach(() => {
  dataFolder.entries.clear();
  dataFolder.failRename = false;
  failWrites = false;
});

const config = () => import("../../src/exporter/config");

describe("readConfig", () => {
  test("returns null before anything wrote the file", async () => {
    const { readConfig } = await config();
    expect(await readConfig()).toBeNull();
  });

  test("reads what another process wrote", async () => {
    const { readConfig } = await config();
    dataFolder.entries.set("kwik.json", new FakeFile("kwik.json", dataFolder));
    dataFolder.entries.get("kwik.json")!.text = JSON.stringify({ root: "/Users/me/Book" });

    const parsed = await readConfig();
    expect(parsed?.root).toBe("/Users/me/Book");
  });

  test("reads a file with a UTF-8 BOM, as PowerShell 5.1 writes it", async () => {
    const { readConfig } = await config();
    dataFolder.entries.set("kwik.json", new FakeFile("kwik.json", dataFolder));
    dataFolder.entries.get("kwik.json")!.text = "\uFEFF" + JSON.stringify({ root: "/Users/me/Book" });

    expect((await readConfig())?.root).toBe("/Users/me/Book");
  });

  test("a malformed file is ignored, not thrown", async () => {
    const { readConfig } = await config();
    dataFolder.entries.set("kwik.json", new FakeFile("kwik.json", dataFolder));
    dataFolder.entries.get("kwik.json")!.text = "{ this is not json";

    const warnings: unknown[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args);
    try {
      expect(await readConfig()).toBeNull();
    } finally {
      console.warn = original;
    }
    // Quietly losing the session would be the worse failure: it says so.
    expect(warnings.length).toBe(1);
  });
});

describe("saveConfig", () => {
  test("writes a whole document on first write, then merges", async () => {
    const { readConfig, saveConfig } = await config();

    await saveConfig({ root: "/p" });
    expect((await readConfig())?.root).toBe("/p");

    await saveConfig({ psdFolder: "/p/Photoshop/book" });
    const after = await readConfig();
    expect(after?.root).toBe("/p");
    expect(after?.psdFolder).toBe("/p/Photoshop/book");
  });

  test("keeps keys another process put in the file", async () => {
    const { readConfig, saveConfig } = await config();
    dataFolder.entries.set("kwik.json", new FakeFile("kwik.json", dataFolder));
    dataFolder.entries.get("kwik.json")!.text = JSON.stringify({
      root: "/p",
      writtenBy: "kwik-cli",
      handoff: { agent: "smithers", at: 1 },
    });

    await saveConfig({ book: "book01" });

    const raw = JSON.parse(dataFolder.entries.get("kwik.json")!.text);
    expect(raw.writtenBy).toBe("kwik-cli");
    expect(raw.handoff).toEqual({ agent: "smithers", at: 1 });
    expect(raw.book).toBe("book01");
    expect((await readConfig())?.root).toBe("/p");
  });

  test("a BOM written by another tool does not lose that tool's keys", async () => {
    const { saveConfig } = await config();
    dataFolder.entries.set("kwik.json", new FakeFile("kwik.json", dataFolder));
    dataFolder.entries.get("kwik.json")!.text =
      "\uFEFF" + JSON.stringify({ root: "/p", writtenBy: "powershell" });

    await saveConfig({ book: "biscuit" });

    const raw = JSON.parse(dataFolder.entries.get("kwik.json")!.text);
    expect(raw.writtenBy).toBe("powershell");
    expect(raw.book).toBe("biscuit");
  });

  test("stamps version and updatedAt", async () => {
    const { saveConfig } = await config();
    await saveConfig({ root: "/p" });
    const raw = JSON.parse(dataFolder.entries.get("kwik.json")!.text);
    expect(raw.version).toBe(1);
    expect(Number.isNaN(Date.parse(raw.updatedAt))).toBe(false);
  });

  test("never leaves a temp file behind", async () => {
    const { saveConfig } = await config();
    await saveConfig({ root: "/p" });
    expect([...dataFolder.entries.keys()]).toEqual(["kwik.json"]);
  });

  test("a failed write returns null instead of claiming success", async () => {
    const { saveConfig } = await config();
    // The old file must survive a failed rewrite: the memory is replaceable, the
    // file another process may be reading is not.
    dataFolder.failRename = true;
    expect(await saveConfig({ root: "/p" })).toBeNull();

    dataFolder.failRename = false;
    expect(await saveConfig({ root: "/p" })).not.toBeNull();
  });
});
