/**
 * psdThumbnail.ts — the preview image Photoshop already writes into every .psd.
 *
 * Every PSD carries its own thumbnail in the Image Resources block (resource
 * 1036 as JPEG, or the older 1033 as raw pixels). Reading it costs one file read
 * and no Photoshop round-trip: no `app.open`, no executeAsModal, no document
 * churn on the main thread — which matters because this runs for every row of the
 * panel's file list, not once per click.
 *
 * This file is deliberately pure: bytes in, bytes out, no UXP imports, so it can
 * be tested headlessly against a synthetic PSD and a real one (see
 * dev/exporter-tests/psdThumbnail.test.ts). The blob/object-URL plumbing lives in
 * psdThumbnails.ts.
 *
 * Layout (Adobe's "Photoshop File Formats" spec):
 *
 *   header        26 bytes: '8BPS', version, reserved, channels, height, width, depth, mode
 *   color mode    u32 length + data
 *   resources     u32 length + blocks
 *   block         '8BIM', u16 id, pascal name (padded to even), u32 size, data (padded to even)
 *   thumbnail     28-byte header, then compressedSize bytes of JPEG (1036)
 *                 or the raw BGR pixels (1033)
 */

export interface PsdThumbnail {
  /** "image/jpeg" for 1036, "image/uncompressed" for the legacy 1033 resource. */
  mime: "image/jpeg" | "image/uncompressed";
  width: number;
  height: number;
  /** 3 for RGB, 4 for RGBA; the JPEG path is always 3. */
  components: number;
  /** JPEG payload, or RGB pixels (already swapped out of the legacy BGR order). */
  bytes: Uint8Array;
}

const SIGNATURE_8BPS = 0x38425053; // '8BPS'
const THUMBNAIL_JPEG = 1036;
const THUMBNAIL_BGR = 1033;
const THUMBNAIL_HEADER_BYTES = 28;

/**
 * parsePsdThumbnail — the embedded preview, or null.
 *
 * Null is a normal answer, not an error: an unflattened/maximised file, a file
 * saved with "Maximize Compatibility" off and no thumbnail, a non-PSD, or a
 * truncated download all land here, and the caller draws a placeholder.
 */
export function parsePsdThumbnail(input: ArrayBuffer | Uint8Array): PsdThumbnail | null {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 30) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at);
  const u32 = (at: number) => view.getUint32(at);

  if (u32(0) !== SIGNATURE_8BPS) return null;
  const version = u16(4);
  // 1 = PSD, 2 = PSB. Both share this header and the resource block layout; only
  // the layer/mask section uses 64-bit lengths, and it comes after the
  // resources, so it is never reached here.
  if (version !== 1 && version !== 2) return null;

  // Color mode data sits between the header and the resources and is almost
  // always empty, but it is not allowed to be assumed empty.
  let p = 26;
  if (p + 4 > bytes.length) return null;
  const colorModeLength = u32(p);
  p += 4 + colorModeLength;

  if (p + 4 > bytes.length) return null;
  const resourcesLength = u32(p);
  p += 4;
  const resourcesEnd = Math.min(p + resourcesLength, bytes.length);

  let legacy: PsdThumbnail | null = null;

  while (p + 12 <= resourcesEnd) {
    if (u32(p) !== 0x3842494d) break; // '8BIM' — anything else means we lost the frame

    const id = u16(p + 4);
    p += 6;

    // Pascal string, padded so the whole field is even.
    const nameLength = bytes[p];
    p += 1 + nameLength;
    if ((1 + nameLength) % 2 !== 0) p += 1;

    if (p + 4 > resourcesEnd) break;
    const size = u32(p);
    const dataStart = p + 4;
    const dataEnd = dataStart + size;
    if (dataEnd > resourcesEnd) break;

    if (id === THUMBNAIL_JPEG || id === THUMBNAIL_BGR) {
      const found = readThumbnailResource(bytes.subarray(dataStart, dataEnd), id);
      // 1036 wins: it is what Photoshop has written for 20 years, and its pixels
      // are already JPEG-encoded. Keep looking for it if only 1033 was seen.
      if (found && found.mime === "image/jpeg") return found;
      if (found && !legacy) legacy = found;
    }

    // Each block is padded to an even offset.
    p = dataEnd + (size % 2);
  }

  return legacy;
}

function readThumbnailResource(data: Uint8Array, id: number): PsdThumbnail | null {
  if (data.length < THUMBNAIL_HEADER_BYTES) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

  const format = view.getUint32(0);
  if (format !== 1) return null; // 1 = kJpegRGB (or kRawRGB for 1033)

  const width = view.getUint32(4);
  const height = view.getUint32(8);
  const widthBytes = view.getUint32(12);
  const compressedSize = view.getUint32(20);
  const bitsPerPixel = view.getUint16(24);

  if (width <= 0 || height <= 0 || width > 1024 || height > 1024) return null;
  const payload = data.subarray(THUMBNAIL_HEADER_BYTES, THUMBNAIL_HEADER_BYTES + compressedSize);

  if (id === THUMBNAIL_JPEG) {
    // JPEG SOI. Guards against a resource that claims 1036 but holds something
    // else, which the blob path would otherwise fail to decode silently.
    if (payload.length < 3 || payload[0] !== 0xff || payload[1] !== 0xd8) return null;
    return { mime: "image/jpeg", width, height, components: 3, bytes: payload };
  }

  // 1033 stores BGR (Adobe's spec) at 24 bits per pixel. `widthBytes` is the
  // stride, which may be padded beyond width*3, so rows are copied individually.
  const rowBytes = Math.min(widthBytes || width * 3, width * 3);
  const expected = rowBytes * height;
  if (bitsPerPixel !== 24 || payload.length < expected) return null;

  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const from = y * Math.min(widthBytes || width * 3, payload.length / height);
    for (let x = 0; x < width; x++) {
      const src = from + x * 3;
      const dst = (y * width + x) * 3;
      rgb[dst] = payload[src + 2]; // R <- B
      rgb[dst + 1] = payload[src + 1];
      rgb[dst + 2] = payload[src]; // B <- R
    }
  }
  return { mime: "image/uncompressed", width, height, components: 3, bytes: rgb };
}
