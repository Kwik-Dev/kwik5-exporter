/**
 * pageOrder.ts — the page order, in one place.
 *
 * The list in the panel is drag-reorderable, and the order is persisted in the
 * psd folder's `kwikconfig.json` as `pages`. Two things have to agree for that to
 * hold: the reorder itself, and the sort applied when the folder is read back.
 * They live here, with no UXP imports, so they can be tested headlessly — the
 * bug this file replaced was exactly a disagreement between the two (the write
 * happened, the read ignored it).
 */

/** A page list item, as far as ordering cares. */
export interface Named {
  name: string;
}

/**
 * moveItem — take the item at `from` and put it at `to`.
 *
 * A move, not a swap: dragging page 1 to slot 9 should leave the other pages in
 * their relative order, and a swap both breaks that and is not what "put this
 * page here" means anywhere else.
 *
 * Out-of-range indices return the list unchanged, so a stray drop (a drag that
 * began outside the list, a row removed mid-drag) can never silently rewrite the
 * order — the failure mode that turned into "the pages sometimes reorder
 * themselves".
 */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (!Number.isInteger(from) || !Number.isInteger(to)) return items;
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = items.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * savedOrderOf — the `pages` names from a kwikconfig.json value.
 *
 * Tolerant on purpose: the file is written by this panel but also by hand, and
 * entries have been both `"p1.psd"` and `{name, alias}` over time. Anything
 * unusable is dropped rather than throwing, because a broken config must not stop
 * a folder from opening.
 */
export function savedOrderOf(rawPages: unknown): string[] {
  if (!Array.isArray(rawPages)) return [];
  const names: string[] = [];
  for (const page of rawPages) {
    const name = typeof page === "string"
      ? page
      : page && typeof page === "object"
        ? (page as any).name || (page as any).psd
        : "";
    if (typeof name === "string" && name) names.push(name);
  }
  return names;
}

/**
 * orderBySaved — the saved order first, everything else after, in its own order.
 *
 * Sorting by rank with `MAX_SAFE_INTEGER` for unknown names keeps Array.sort's
 * stability doing the work: a page added since the last drag lands at the end
 * instead of jumping to the top, and two files the config has never seen keep the
 * order the filesystem gave them.
 */
export function orderBySaved<T extends Named>(items: T[], savedOrder: string[]): T[] {
  if (savedOrder.length === 0) return items.slice();

  const rank = new Map<string, number>();
  savedOrder.forEach((name, index) => {
    if (!rank.has(name)) rank.set(name, index);
  });

  return items.slice().sort((a, b) => {
    const ra = rank.has(a.name) ? rank.get(a.name)! : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(b.name) ? rank.get(b.name)! : Number.MAX_SAFE_INTEGER;
    return ra - rb;
  });
}

/** namesOf — what gets written to `kwikconfig.json`'s `pages`. */
export function namesOf(items: Named[]): string[] {
  return items.map((item) => item.name);
}
