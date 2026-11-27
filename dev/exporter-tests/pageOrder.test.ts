/**
 * dev/exporter-tests/pageOrder.test.ts — the page order.
 *
 * This is the pair of functions behind "the drag sometimes doesn't stick": the
 * reorder writes `kwikconfig.json`, and the sort applies it when the folder is
 * read back. Each is trivial alone; what broke was that only one of them ran.
 */

import { describe, expect, test } from "bun:test";
import { moveItem, namesOf, orderBySaved, savedOrderOf } from "../../src/utils/pageOrder";

const pages = (...names: string[]) => names.map((name) => ({ name }));

describe("moveItem", () => {
  test("moves an item down without disturbing the others' order", () => {
    expect(namesOf(moveItem(pages("a", "b", "c", "d"), 0, 2))).toEqual(["b", "c", "a", "d"]);
  });

  test("moves an item up", () => {
    expect(namesOf(moveItem(pages("a", "b", "c", "d"), 3, 1))).toEqual(["a", "d", "b", "c"]);
  });

  test("is a move, not a swap", () => {
    // The old swap turned this into ["d","b","c","a"]: dragging one page moved
    // the *other* page to the top, which is what made reordering feel random.
    expect(namesOf(moveItem(pages("a", "b", "c", "d"), 0, 3))).toEqual(["b", "c", "d", "a"]);
  });

  test("dropping an item onto itself changes nothing", () => {
    const list = pages("a", "b", "c");
    expect(moveItem(list, 1, 1)).toEqual(list);
  });

  test("refuses indices that are not integers", () => {
    // These are what a drop used to produce when the pointer was over the
    // thumbnail: getAttribute() gave a string, or null when it gave nothing, and
    // splice(null, …) coerced to 0 — the dragged page silently jumped to the top.
    const list = pages("a", "b", "c");
    expect(moveItem(list, 0, null as any)).toEqual(list);
    expect(moveItem(list, 0, undefined as any)).toEqual(list);
    expect(moveItem(list, NaN as any, 1)).toEqual(list);
    expect(moveItem(list, 0, "2" as any)).toEqual(list);
  });

  test("refuses out-of-range indices", () => {
    const list = pages("a", "b", "c");
    expect(moveItem(list, -1, 1)).toEqual(list);
    expect(moveItem(list, 0, 3)).toEqual(list);
    expect(moveItem(list, 9, 0)).toEqual(list);
  });

  test("returns a new array and leaves the input untouched", () => {
    const list = pages("a", "b", "c");
    const next = moveItem(list, 0, 1);
    expect(next).not.toBe(list);
    expect(namesOf(list)).toEqual(["a", "b", "c"]);
  });

  test("handles an empty list", () => {
    expect(moveItem([], 0, 0)).toEqual([]);
  });
});

describe("savedOrderOf", () => {
  test("reads the shape setKwikConfig writes", () => {
    expect(savedOrderOf([{ name: "p2.psd", alias: "p2" }, { name: "p1.psd", alias: "p1" }]))
      .toEqual(["p2.psd", "p1.psd"]);
  });

  test("accepts bare names and the older `psd` key", () => {
    expect(savedOrderOf(["p1.psd", { psd: "p3.psd" }])).toEqual(["p1.psd", "p3.psd"]);
  });

  test("drops what it cannot use instead of throwing", () => {
    expect(savedOrderOf([null, 42, {}, { name: "" }, "ok.psd"])).toEqual(["ok.psd"]);
    expect(savedOrderOf(undefined)).toEqual([]);
    expect(savedOrderOf({ pages: ["a"] })).toEqual([]);
  });
});

describe("orderBySaved", () => {
  test("applies the saved order", () => {
    const disk = pages("p1.psd", "p2.psd", "p3.psd");
    expect(namesOf(orderBySaved(disk, ["p3.psd", "p1.psd", "p2.psd"])))
      .toEqual(["p3.psd", "p1.psd", "p2.psd"]);
  });

  test("keeps a page the config has never seen at the end", () => {
    const disk = pages("new.psd", "p1.psd", "p2.psd");
    expect(namesOf(orderBySaved(disk, ["p2.psd", "p1.psd"])))
      .toEqual(["p2.psd", "p1.psd", "new.psd"]);
  });

  test("unknown pages keep their own relative order", () => {
    const disk = pages("a.psd", "b.psd", "p1.psd");
    expect(namesOf(orderBySaved(disk, ["p1.psd"]))).toEqual(["p1.psd", "a.psd", "b.psd"]);
  });

  test("with no saved order, disk order wins", () => {
    expect(namesOf(orderBySaved(pages("b", "a"), []))).toEqual(["b", "a"]);
  });

  test("survives a saved order naming pages that are gone", () => {
    const disk = pages("p1.psd", "p2.psd");
    expect(namesOf(orderBySaved(disk, ["gone.psd", "p2.psd"]))).toEqual(["p2.psd", "p1.psd"]);
  });

  test("is stable when every name is unknown", () => {
    const disk = pages("a", "b", "c", "d");
    expect(namesOf(orderBySaved(disk, ["x"]))).toEqual(["a", "b", "c", "d"]);
  });

  test("does not mutate the input", () => {
    const disk = pages("p1.psd", "p2.psd");
    orderBySaved(disk, ["p2.psd", "p1.psd"]);
    expect(namesOf(disk)).toEqual(["p1.psd", "p2.psd"]);
  });
});
