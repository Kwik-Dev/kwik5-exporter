/**
 * psdThumbnails.ts — turning each .psd row into an <img src>.
 *
 * Two sources, in this order:
 *
 * 1. the preview Photoshop embeds in the .psd (psdThumbnail.ts) — free for any
 *    file that Photoshop itself saved;
 * 2. a preview *next to* the page, which is what a pipeline-generated PSD has:
 *    `Scripts/psd_thumbnails.py` writes `thumbnail.png`, and the plate under
 *    `art/` is the last resort. PSDs written by `create_layered_psd.py` carry
 *    only an ICC profile (resource 1057), so without this every row in a
 *    generated book would be a placeholder.
 *
 * UXP's `URL.createObjectURL` is what keeps this cheap: the JPEG/PNG never
 * leaves memory, so there is no temp file to clean up and no base64 to inflate.
 *
 * A PSD is big (20 MB+ here) and `File.read` has no offset/length option, so the
 * whole file is read even though the thumbnail sits in the first few kilobytes.
 * That is why loading is sequential and cached by (path, size, mtime): ten rows
 * cost ten reads once, not ten reads per render.
 */

import { storage } from "uxp";
import { parsePsdThumbnail, PsdThumbnail } from "./psdThumbnail";

const fs = storage.localFileSystem;

/**
 * Refuse to pull in something absurd. The embedded preview is worth ~200 ms and
 * ~20 MB of read; a 500 MB flattened master is not worth stalling the panel for.
 * (The sibling previews below are small files and are not capped.)
 */
const MAX_PSD_BYTES = 128 * 1024 * 1024;

/**
 * Preview files a page folder may carry, best first.
 *
 * `thumbnail.png` is written by `Scripts/psd_thumbnails.py` in the book pipeline;
 * the plates are the fallback for a project that has not run it yet. Both are
 * relative to the folder named after the page (`p1.psd` → `p1/`).
 */
const PREVIEW_PATHS: string[][] = [
  ["thumbnail.png"],
  ["art", "bg-large.png"],
  ["art", "bg.png"],
];

interface CacheEntry {
  /** identity of the file version the URL was built from */
  key: string;
  url: string;
}

/** nativePath -> URL, kept for the life of the plugin session. */
const cache = new Map<string, CacheEntry>();

/**
 * thumbnailFor — an object URL for `folder/name`'s preview, or null.
 *
 * Null means "draw a placeholder": no embedded thumbnail and no sibling preview,
 * too large, not a PSD, or the blob layer is unavailable. None of those are worth
 * an error in the UI — a file list still has to be usable when one row has no
 * picture.
 */
export async function thumbnailFor(folder: any, name: string): Promise<string | null> {
  const embedded = await embeddedThumbnail(folder, name);
  if (embedded) return embedded;

  const sibling = await siblingThumbnail(folder, name);
  if (sibling) return sibling;

  return null;
}

async function embeddedThumbnail(folder: any, name: string): Promise<string | null> {
  let entry: any;
  try {
    entry = await folder.getEntry(name);
  } catch (_) {
    return null;
  }
  if (!entry || !entry.isFile) return null;

  const path = String(entry.nativePath || name);
  const key = await versionKey(entry);
  const hit = cache.get(path);
  if (hit && hit.key === key) return hit.url;

  const meta = await entry.getMetadata().catch(() => null);
  if (meta && typeof meta.size === "number" && meta.size > MAX_PSD_BYTES) {
    console.warn(`exporter: ${name} is ${Math.round(meta.size / 1048576)} MB, skipping its thumbnail`);
    return null;
  }

  let thumbnail: PsdThumbnail | null = null;
  try {
    const buffer = await entry.read({ format: storage.formats.binary });
    thumbnail = parsePsdThumbnail(buffer);
  } catch (e) {
    console.warn(`exporter: cannot read the thumbnail in ${name}`, e);
    return null;
  }
  if (!thumbnail) return null;

  const url = toObjectUrl(thumbnail.bytes, thumbnail.mime, thumbnail);
  if (!url) return null;
  return remember(path, key, url);
}

async function siblingThumbnail(folder: any, name: string): Promise<string | null> {
  const pageFolder = await folder.getEntry(name.replace(/\.psd$/i, "")).catch(() => null);
  if (!pageFolder || !pageFolder.isFolder) return null;

  for (const parts of PREVIEW_PATHS) {
    let current = pageFolder;
    let found: any = null;
    for (const part of parts) {
      found = await current.getEntry(part).catch(() => null);
      if (!found) break;
      current = found;
    }
    if (!found || !found.isFile) continue;

    const path = String(found.nativePath || `${name}/${parts.join("/")}`);
    const key = await versionKey(found);
    const hit = cache.get(path);
    if (hit && hit.key === key) return hit.url;

    try {
      const bytes = await found.read({ format: storage.formats.binary });
      const url = toObjectUrl(new Uint8Array(bytes), mimeFor(parts[0]), null);
      if (url) return remember(path, key, url);
    } catch (e) {
      console.warn(`exporter: cannot read ${parts.join("/")} for ${name}`, e);
    }
  }
  return null;
}

function mimeFor(fileName: string): string {
  const lower = String(fileName).toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "image/png";
}

async function versionKey(entry: any): Promise<string> {
  const meta = await entry.getMetadata().catch(() => null);
  const size = meta && meta.size != null ? meta.size : "";
  const modified = meta && meta.dateModified ? new Date(meta.dateModified).getTime() : "";
  return `${entry.nativePath || entry.name}|${size}|${modified}`;
}

function remember(path: string, key: string, url: string): string {
  const previous = cache.get(path);
  // A regenerated URL replaces the old one; the previous object URL is revoked so
  // editing a page twice in a session does not leak a blob per save.
  if (previous && previous.url !== url) revoke(previous.url);
  cache.set(path, { key, url });
  return url;
}

/**
 * toObjectUrl — wrap the image in whatever this host can turn into a URL.
 *
 * `ImageBlob` is Photoshop's own type and is the documented way to get an
 * uncompressed preview on screen; a plain `Blob` covers JPEG and PNG. If neither
 * can be turned into a URL, a data URL is the last resort (thumbnail-sized, so
 * the base64 cost is tolerable) and null means "no thumbnail" rather than a throw.
 */
function toObjectUrl(bytes: Uint8Array, mime: string, meta: PsdThumbnail | null): string | null {
  const source = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const globalAny = globalThis as any;
  let blob: any = null;

  try {
    if (meta && mime === "image/uncompressed" && typeof globalAny.ImageBlob === "function") {
      blob = new globalAny.ImageBlob(source, {
        type: "image/uncompressed",
        width: meta.width,
        height: meta.height,
        colorSpace: "RGB",
        hasAlpha: false,
        components: meta.components,
        componentSize: 8,
        pixelFormat: "RGB",
        colorProfile: "",
      });
    } else if (typeof globalAny.Blob === "function") {
      blob = new globalAny.Blob([source], { type: mime });
    }
  } catch (e) {
    console.warn("exporter: cannot build a thumbnail blob", e);
  }

  if (blob && typeof globalAny.URL?.createObjectURL === "function") {
    try {
      return globalAny.URL.createObjectURL(blob);
    } catch (e) {
      console.warn("exporter: cannot create a thumbnail URL", e);
    }
  }

  return dataUrl(bytes, mime);
}

function dataUrl(bytes: Uint8Array, mime: string): string | null {
  const btoa = (globalThis as any).btoa;
  if (typeof btoa !== "function") return null;
  try {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 4096) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 4096) as any);
    }
    return `data:${mime};base64,${btoa(binary)}`;
  } catch (_) {
    return null;
  }
}

function revoke(url: string): void {
  if (url.startsWith("data:")) return;
  try {
    (globalThis as any).URL?.revokeObjectURL?.(url);
  } catch (_) {
    // already gone
  }
}

/** forget() drops one file's cached URL, for when a page was re-exported in place. */
export function forget(name: string): void {
  for (const [path, entry] of cache) {
    if (path.endsWith(name)) {
      revoke(entry.url);
      cache.delete(path);
    }
  }
}

/** forgetAll() — plugin-level cleanup, called when the panel is destroyed. */
export function forgetAll(): void {
  for (const entry of cache.values()) revoke(entry.url);
  cache.clear();
}
