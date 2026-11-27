/**
 * dev/exporter-tests/config.test.ts — kwik.json's pure half.
 *
 * The file is written by other processes as often as by the panel, so the
 * interesting cases are the ones a hand-written file produces: a missing
 * version, a relative path, a book folder with no book name, keys this build has
 * never heard of. None of those may throw, and none may silently point the panel
 * at a folder it did not mean.
 */

import { describe, expect, test } from "bun:test";
import {
  CONFIG_FILE,
  CONFIG_VERSION,
  applyConfig,
  configSignature,
  emptyConfig,
  parseConfig,
} from "../../src/exporter/protocol";

describe("the config file", () => {
  test("is kwik.json, not the panel's kwikconfig.json", () => {
    expect(CONFIG_FILE).toBe("kwik.json");
  });

  test("starts at version 1", () => {
    expect(CONFIG_VERSION).toBe(1);
  });
});

describe("parseConfig", () => {
  test("accepts the minimal file another process would write", () => {
    const config = parseConfig({ root: "/Users/me/GitHub/MyBook" });
    expect(config.root).toBe("/Users/me/GitHub/MyBook");
    expect(config.psdFolder).toBe("");
    expect(config.bookFolder).toBe("");
    // A file with no version is not an error: refusing it would cost the user
    // the session for a field they had no reason to write.
    expect(config.version).toBe(CONFIG_VERSION);
  });

  test("normalises trailing separators so two spellings compare equal", () => {
    const a = parseConfig({ root: "/Users/me/Book/" });
    const b = parseConfig({ root: "/Users/me/Book" });
    expect(a.root).toBe(b.root);
    expect(configSignature(a)).toBe(configSignature(b));
  });

  test("keeps a Windows path intact", () => {
    expect(parseConfig({ root: "C:\\Users\\me\\Book" }).root).toBe("C:\\Users\\me\\Book");
    expect(parseConfig({ root: "C:/Users/me/Book" }).root).toBe("C:/Users/me/Book");
  });

  test("refuses a relative path rather than resolving it against Photoshop", () => {
    // It would otherwise point at Photoshop's working directory, which is not
    // where the user meant, and the failure would be silent.
    expect(parseConfig({ root: "../MyBook", psdFolder: "Book/Photoshop/book" }).root).toBe("");
    expect(parseConfig({ psdFolder: "Book/Photoshop/book" }).psdFolder).toBe("");
  });

  test("derives the book name from its folder when the key is absent", () => {
    const config = parseConfig({ root: "/p", bookFolder: "/p/Solar2D/App/book01" });
    expect(config.book).toBe("book01");
  });

  test("refuses a book name containing a separator", () => {
    expect(parseConfig({ root: "/p", book: "../book" }).book).toBe("");
  });

  test("survives garbage without throwing", () => {
    for (const raw of [null, undefined, 42, "text", [], [{}], { root: 7 }, { root: {} }]) {
      expect(() => parseConfig(raw)).not.toThrow();
      expect(parseConfig(raw).root).toBe("");
    }
  });

  test("an unknown version still reads the fields it knows", () => {
    const config = parseConfig({ version: 99, root: "/p", book: "book01" });
    expect(config.version).toBe(99);
    expect(config.root).toBe("/p");
    expect(config.book).toBe("book01");
  });

  test("drops a NUL, which no path may contain", () => {
    expect(parseConfig({ root: "/p\0q" }).root).toBe("");
  });

  test("ignores unknown keys", () => {
    const config = parseConfig({ root: "/p", somethingElse: true }) as any;
    expect(config.somethingElse).toBeUndefined();
  });
});

describe("applyConfig", () => {
  test("a patch overrides, and an empty string clears", () => {
    const base = parseConfig({ root: "/p", psdFolder: "/p/Photoshop/book", book: "book" });
    expect(applyConfig(base, { psdFolder: "" }).psdFolder).toBe("");
  });

  test("omitting a key leaves it alone", () => {
    const base = parseConfig({ root: "/p", book: "book01" });
    expect(applyConfig(base, { root: "/q" }).book).toBe("book01");
  });

  test("stamps updatedAt and pins the version", () => {
    const next = applyConfig(emptyConfig(), { root: "/p" });
    expect(next.version).toBe(CONFIG_VERSION);
    expect(next.updatedAt).not.toBe("");
    expect(Number.isNaN(Date.parse(next.updatedAt))).toBe(false);
  });

  test("applying the same patch twice is idempotent apart from the stamp", () => {
    const once = applyConfig(emptyConfig(), { root: "/p", book: "b" });
    const twice = applyConfig(once, { root: "/p", book: "b" });
    expect(configSignature(twice)).toBe(configSignature(once));
  });
});

describe("configSignature", () => {
  test("ignores updatedAt, so a rewrite is not a reconfiguration", () => {
    const a = { ...emptyConfig(), root: "/p", updatedAt: "2020-01-01T00:00:00Z" };
    const b = { ...emptyConfig(), root: "/p", updatedAt: "2026-01-01T00:00:00Z" };
    expect(configSignature(a)).toBe(configSignature(b));
  });

  test("differs when any folder differs", () => {
    const base = { ...emptyConfig(), root: "/p" };
    expect(configSignature(base)).not.toBe(configSignature({ ...base, root: "/q" }));
    expect(configSignature(base)).not.toBe(configSignature({ ...base, psdFolder: "/p/Photoshop/b" }));
    expect(configSignature(base)).not.toBe(configSignature({ ...base, book: "b" }));
    expect(configSignature(base)).not.toBe(configSignature({ ...base, bookFolder: "/p/Solar2D/App/b" }));
  });
});
