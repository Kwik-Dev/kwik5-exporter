/**
 * dev/exporter-tests/protocol.test.ts — the pure half of the mailbox client.
 *
 * protocol.ts deliberately imports nothing from UXP, so these run headless:
 *   bun run test:exporter
 *
 * Anything that touches Photoshop lives in verbs.ts and is covered by the manual
 * round trip instead (docs/EXPORTER.md in kwik5-CLI, step 8).
 */

import { describe, expect, test } from "bun:test";
import {
  CATALOG,
  ID_PATTERN,
  ROOT_STORAGE_KEY,
  PROTOCOL,
  errorResult,
  heartbeatPayload,
  isUsable,
  mailboxPaths,
  okResult,
  resultFileName,
  selectNext,
} from "../../src/exporter/protocol";

const command = (over: Record<string, unknown> = {}) => ({
  protocol: PROTOCOL,
  id: "cmd-abc123",
  verb: "ping",
  args: {},
  enqueuedAt: "2026-10-06T10:00:00Z",
  deadline: "2026-10-06T10:10:00Z",
  ...over,
});

describe("the protocol number", () => {
  // Literal, not relative: every other assertion here uses the constant, so
  // bumping PROTOCOL alone would leave this whole suite green while the CLI -
  // which pins the literal on its side - refuses every command.
  test("is 1 on the panel side too", () => {
    expect(PROTOCOL).toBe(1);
    expect(isUsable({ ...command(), protocol: 1 }, Date.parse("2026-10-06T10:00:00Z"))).toBe(true);
    expect(isUsable({ ...command(), protocol: 2 }, Date.parse("2026-10-06T10:00:00Z"))).toBe(false);
  });
});

describe("the mailbox layout", () => {
  // Literals, not a round trip through the same helper: PROTOCOL.md §2.1 binds
  // these names, and the CLI derives its side independently.
  test("is the documented one", () => {
    expect(mailboxPaths("/tmp/Book")).toEqual({
      dir: "/tmp/Book/.kwik/exporter",
      outbox: "/tmp/Book/.kwik/exporter/outbox",
      inbox: "/tmp/Book/.kwik/exporter/inbox",
      heartbeat: "/tmp/Book/.kwik/exporter/plugin.json",
    });
  });

  test("tolerates a trailing separator", () => {
    expect(mailboxPaths("/tmp/Book/").dir).toBe("/tmp/Book/.kwik/exporter");
  });

  test("names a result after its id", () => {
    expect(resultFileName("cmd-abc123")).toBe("cmd-abc123.result.json");
  });

  // The CLI builds its side with the platform separator; Windows must not end up
  // with a path that is half backslash, half forward slash.
  test("normalises a Windows root", () => {
    expect(mailboxPaths("C:\\Users\\me\\Book").outbox).toBe("C:/Users/me/Book/.kwik/exporter/outbox");
    expect(mailboxPaths("C:\\Users\\me\\Book\\").dir).toBe("C:/Users/me/Book/.kwik/exporter");
  });
});

describe("an id", () => {
  test("accepts what the CLI issues", () => {
    for (const id of ["cmd-abc123", "cmd-1", "used-once", "demo-async-1", "a"]) {
      expect(ID_PATTERN.test(id)).toBe(true);
    }
  });

  // The id is a file name, so these are the ones that would escape the mailbox.
  test("refuses a path or a dot segment", () => {
    for (const id of ["../project", "..", ".", "", "-lead", "a/b", "a\\b", "x".repeat(65)]) {
      expect(ID_PATTERN.test(id)).toBe(false);
    }
  });
});

describe("isUsable", () => {
  test("accepts a well-formed, unexpired command", () => {
    expect(isUsable(command(), Date.parse("2026-10-06T10:00:01Z"))).toBe(true);
  });

  test("refuses another protocol version rather than mis-executing it", () => {
    expect(isUsable(command({ protocol: PROTOCOL + 1 }))).toBe(false);
  });

  test("refuses an id that would escape the mailbox", () => {
    expect(isUsable(command({ id: "../../project.json" }))).toBe(false);
  });

  test("refuses a command past its deadline", () => {
    // The CLI has already reported a timeout for this one, so running it would
    // be work nobody is waiting for.
    expect(isUsable(command(), Date.parse("2026-10-06T10:10:01Z"))).toBe(false);
  });

  test("refuses junk", () => {
    for (const value of [null, undefined, 42, "cmd", {}, { protocol: PROTOCOL }]) {
      expect(isUsable(value)).toBe(false);
    }
  });

  // A command we cannot judge is a command we must not run: without a deadline
  // it can never be swept either, so it would occupy the queue forever.
  test("refuses a command with no usable deadline", () => {
    const now = Date.parse("2026-10-06T10:00:00Z");
    expect(isUsable(command({ deadline: undefined }), now)).toBe(false);
    expect(isUsable(command({ deadline: 12345 }), now)).toBe(false);
    expect(isUsable(command({ deadline: "sometime" }), now)).toBe(false);
  });

  test("refuses args that are not an object", () => {
    const now = Date.parse("2026-10-06T10:00:00Z");
    expect(isUsable(command({ args: "nope" }), now)).toBe(false);
    expect(isUsable(command({ args: [] }), now)).toBe(false);
    expect(isUsable(command({ args: undefined }), now)).toBe(false);
  });

  test("treats exactly-at-deadline as usable", () => {
    const deadline = Date.parse("2026-10-06T10:10:00Z");
    expect(isUsable(command(), deadline)).toBe(true);
    expect(isUsable(command(), deadline + 1)).toBe(false);
  });
});

describe("selectNext", () => {
  const now = Date.parse("2026-10-06T10:00:00Z");

  test("picks the oldest command, not the first file name", () => {
    const next = selectNext(
      [
        command({ id: "cmd-zzz", enqueuedAt: "2026-10-06T09:59:30Z" }),
        command({ id: "cmd-aaa", enqueuedAt: "2026-10-06T09:59:00Z" }),
      ],
      now,
    );
    expect(next?.id).toBe("cmd-aaa");
  });

  test("skips expired and foreign commands", () => {
    const next = selectNext(
      [
        command({ id: "cmd-old", deadline: "2026-10-06T09:00:00Z" }),
        command({ id: "cmd-other", protocol: PROTOCOL + 1 }),
        command({ id: "cmd-live", enqueuedAt: "2026-10-06T09:59:00Z" }),
      ],
      now,
    );
    expect(next?.id).toBe("cmd-live");
  });

  test("returns null when there is nothing to do", () => {
    expect(selectNext([], now)).toBeNull();
    expect(selectNext([command({ deadline: "2026-10-06T09:00:00Z" })], now)).toBeNull();
  });

  test("is stable for equal stamps, so the same command is chosen every tick", () => {
    const stamp = "2026-10-06T09:59:00Z";
    const first = selectNext([command({ id: "cmd-a", enqueuedAt: stamp }), command({ id: "cmd-b", enqueuedAt: stamp })], now);
    const second = selectNext([command({ id: "cmd-a", enqueuedAt: stamp }), command({ id: "cmd-b", enqueuedAt: stamp })], now);
    expect(first?.id).toBe(second?.id);
  });

  test("sorts an unreadable stamp last, so it cannot jump the queue", () => {
    const next = selectNext(
      [command({ id: "cmd-broken", enqueuedAt: "not a date" }), command({ id: "cmd-good" })],
      now,
    );
    expect(next?.id).toBe("cmd-good");
  });
});

describe("the remembered root", () => {
  // Pinned by literal: this key is the only thing that survives a plugin reload,
  // so renaming it would make every existing panel forget where it was polling -
  // silently, because nothing reads the old key.
  test("uses a stable localStorage key", () => {
    expect(ROOT_STORAGE_KEY).toBe("kwik-exporter-root");
  });
});

describe("the verb catalog", () => {
  // The list both repos must agree on (PROTOCOL.md §5). If the CLI grows a verb,
  // this literal is the thing that fails, and verbs.ts reports the same gap in
  // the panel's console at startup.
  test("is exactly the twenty documented verbs", () => {
    expect([...CATALOG].sort()).toEqual([
      "book.new", "book.select", "export.code", "export.images", "export.scenesIndex",
      "export.selections", "groups.cancel", "groups.list", "groups.unmerge",
      "history.clear", "history.list", "ping", "project.new", "project.open",
      "project.show", "project.status", "psd.scan", "safeArea.create",
      "simulator.load", "validate.layers",
    ]);
    expect(CATALOG.length).toBe(20);
  });

  test("has no duplicates", () => {
    expect(new Set(CATALOG).size).toBe(CATALOG.length);
  });
});

describe("the result envelope", () => {
  test("a completed verb carries the §4.2 fields", () => {
    const result = okResult(command(), ["done"], { pong: true });
    expect(result.protocol).toBe(PROTOCOL);
    expect(result.id).toBe("cmd-abc123");
    expect(result.verb).toBe("ping");
    expect(result.ok).toBe(true);
    expect(result.status).toBe("done");
    expect(result.error).toBeNull();
    expect(result.log).toEqual(["done"]);
    expect(result.data).toEqual({ pong: true });
    expect(Date.parse(result.finishedAt)).not.toBeNaN();
  });

  // A failure is a result, not a missing file: the caller must see the message
  // rather than waiting for its deadline.
  test("a failed verb is a result, with the panel's message", () => {
    const result = errorResult(command(), "Photoshop said no");
    expect(result.ok).toBe(false);
    expect(result.status).toBe("error");
    expect(result.error).toEqual({ code: "plugin_error", message: "Photoshop said no" });
  });
});

describe("the heartbeat", () => {
  test("carries the protocol and a parseable stamp", () => {
    const beat = heartbeatPayload("0.1.0", "25.9.0", "page01.psd");
    expect(beat.protocol).toBe(PROTOCOL);
    expect(beat.plugin).toBe("0.1.0");
    expect(beat.activeDocument).toBe("page01.psd");
    expect(Date.parse(String(beat.at))).not.toBeNaN();
  });
});
