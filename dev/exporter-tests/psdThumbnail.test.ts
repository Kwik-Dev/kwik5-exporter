/**
 * dev/exporter-tests/psdThumbnail.test.ts — the embedded-preview parser.
 *
 * The parser is the only code here that touches a binary format, so it is fed
 * synthetic PSDs built byte-by-byte: the interesting failures are offsets, the
 * pascal-name padding, and the two thumbnail resources disagreeing, none of which
 * a real file exercises on demand. A real .psd is checked separately (see the
 * note at the bottom) because a fixture would be a 20 MB binary in git.
 */

import { describe, expect, test } from "bun:test";
import { parsePsdThumbnail } from "../../src/photoshop/psdThumbnail";

/** Big-endian writer, because every length in a PSD is big-endian. */
class Writer {
  bytes: number[] = [];
  u8(...values: number[]): this {
    this.bytes.push(...values.map((v) => v & 0xff));
    return this;
  }
  u16(value: number): this {
    return this.u8(value >> 8, value);
  }
  u32(value: number): this {
    return this.u8(value >>> 24, value >>> 16, value >>> 8, value);
  }
  ascii(text: string): this {
    return this.u8(...[...text].map((c) => c.charCodeAt(0)));
  }
  raw(values: ArrayLike<number>): this {
    this.bytes.push(...Array.from(values));
    return this;
  }
  toUint8Array(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

const JPEG_PAYLOAD = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9];

/** The 28-byte header every thumbnail resource starts with. */
function thumbnailData(width: number, height: number, payload: number[]): Writer {
  const w = new Writer();
  w.u32(1) // format: 1 = RGB
    .u32(width)
    .u32(height)
    .u32(width * 3) // widthBytes
    .u32(payload.length) // totalSize
    .u32(payload.length) // compressedSize
    .u16(24) // bitsPerPixel
    .u16(1) // planes
    .raw(payload);
  return w;
}

/** One resource block: '8BIM', id, pascal name (padded even), size, data (padded even). */
function resource(id: number, data: Uint8Array, name = ""): Writer {
  const w = new Writer();
  w.ascii("8BIM").u16(id);
  w.u8(name.length);
  if (name) w.ascii(name);
  if ((1 + name.length) % 2 !== 0) w.u8(0);
  w.u32(data.length).raw(data);
  if (data.length % 2 !== 0) w.u8(0); // blocks are padded to an even offset
  return w;
}

function psd(options: {
  resources: Writer[];
  version?: number;
  colorModeData?: number[];
  trailing?: number;
}): Uint8Array {
  const header = new Writer()
    .ascii("8BPS")
    .u16(options.version ?? 1)
    .u8(0, 0, 0, 0, 0, 0) // reserved
    .u16(3) // channels
    .u32(1280) // height
    .u32(1920) // width
    .u16(8) // depth
    .u16(3); // color mode = RGB

  const colorModeData = new Writer().raw(options.colorModeData ?? []);
  const resources = new Writer();
  for (const r of options.resources) resources.raw(r.bytes);

  const out = new Writer();
  out.raw(header.bytes);
  out.u32(colorModeData.bytes.length).raw(colorModeData.bytes);
  out.u32(resources.bytes.length).raw(resources.bytes);
  out.raw(new Array(options.trailing ?? 8).fill(0));
  return out.toUint8Array();
}

describe("parsePsdThumbnail", () => {
  test("reads the JPEG preview and its dimensions", () => {
    const jpeg = thumbnailData(320, 213, JPEG_PAYLOAD);
    const thumbnail = parsePsdThumbnail(psd({ resources: [resource(1036, jpeg.toUint8Array())] }));

    expect(thumbnail).not.toBeNull();
    expect(thumbnail!.mime).toBe("image/jpeg");
    expect(thumbnail!.width).toBe(320);
    expect(thumbnail!.height).toBe(213);
    expect([...thumbnail!.bytes]).toEqual(JPEG_PAYLOAD);
  });

  test("walks past unrelated resources, including a named one", () => {
    // A name whose length is odd forces a pad byte; getting that wrong shifts
    // every following resource by one and silently loses the thumbnail.
    const noisy = [
      resource(0x0404, new Uint8Array([1, 2, 3, 4])), // IPTC
      resource(0x040f, new Uint8Array([9, 9])), // ICC profile
      resource(1036, thumbnailData(160, 160, JPEG_PAYLOAD).toUint8Array()),
    ];
    // Insert a named resource before the thumbnail to exercise the padding.
    noisy.splice(2, 0, resource(0x03ed, new Uint8Array([0, 0, 0, 1]), "abc"));

    const thumbnail = parsePsdThumbnail(psd({ resources: noisy }));
    expect(thumbnail?.width).toBe(160);
  });

  test("prefers 1036 over 1033, whichever comes first", () => {
    const legacy = thumbnailData(2, 1, [10, 20, 30, 40, 50, 60]); // BGR
    const modern = thumbnailData(320, 213, JPEG_PAYLOAD);

    const legacyFirst = parsePsdThumbnail(psd({
      resources: [resource(1033, legacy.toUint8Array()), resource(1036, modern.toUint8Array())],
    }));
    expect(legacyFirst?.mime).toBe("image/jpeg");

    const modernFirst = parsePsdThumbnail(psd({
      resources: [resource(1036, modern.toUint8Array()), resource(1033, legacy.toUint8Array())],
    }));
    expect(modernFirst?.mime).toBe("image/jpeg");
  });

  test("falls back to the legacy resource and swaps BGR to RGB", () => {
    // Two pixels: BGR (10,20,30) and (40,50,60) => RGB (30,20,10) and (60,50,40)
    const legacy = thumbnailData(2, 1, [10, 20, 30, 40, 50, 60]);
    const thumbnail = parsePsdThumbnail(psd({ resources: [resource(1033, legacy.toUint8Array())] }));

    expect(thumbnail?.mime).toBe("image/uncompressed");
    expect(thumbnail?.components).toBe(3);
    expect([...thumbnail!.bytes]).toEqual([30, 20, 10, 60, 50, 40]);
  });

  test("accepts a PSB (version 2) header", () => {
    const jpeg = thumbnailData(320, 213, JPEG_PAYLOAD);
    const thumbnail = parsePsdThumbnail(psd({ version: 2, resources: [resource(1036, jpeg.toUint8Array())] }));
    expect(thumbnail?.mime).toBe("image/jpeg");
  });

  test("survives a non-empty color mode data section", () => {
    // Palette files carry the colour table here; skipping it by a fixed offset
    // is the classic way to lose the resource block.
    const jpeg = thumbnailData(320, 213, JPEG_PAYLOAD);
    const thumbnail = parsePsdThumbnail(psd({
      colorModeData: new Array(768).fill(7),
      resources: [resource(1036, jpeg.toUint8Array())],
    }));
    expect(thumbnail?.mime).toBe("image/jpeg");
  });

  test("returns null for a file with no thumbnail", () => {
    const p = psd({ resources: [resource(0x0404, new Uint8Array([1, 2]))] });
    expect(parsePsdThumbnail(p)).toBeNull();
  });

  test("returns null for something that is not a PSD", () => {
    expect(parsePsdThumbnail(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBeNull();
    expect(parsePsdThumbnail(new Uint8Array(0))).toBeNull();
  });

  test("a truncated file is a null, not a throw", () => {
    const jpeg = thumbnailData(320, 213, JPEG_PAYLOAD);
    const full = psd({ resources: [resource(1036, jpeg.toUint8Array())] });
    for (const length of [20, 26, 30, 40, full.length - 20]) {
      expect(() => parsePsdThumbnail(full.subarray(0, length))).not.toThrow();
    }
  });

  test("a 1036 resource that does not hold a JPEG is refused", () => {
    const bogus = thumbnailData(320, 213, [1, 2, 3, 4, 5, 6]);
    expect(parsePsdThumbnail(psd({ resources: [resource(1036, bogus.toUint8Array())] }))).toBeNull();
  });

  test("accepts an ArrayBuffer as well as a Uint8Array", () => {
    const jpeg = thumbnailData(320, 213, JPEG_PAYLOAD);
    const bytes = psd({ resources: [resource(1036, jpeg.toUint8Array())] });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    expect(parsePsdThumbnail(buffer)?.width).toBe(320);
  });

  test("a view with a non-zero byteOffset is read from the view, not the buffer", () => {
    // UXP hands back an ArrayBuffer, but subarray() views are used for each
    // resource; a DataView built from the wrong offset reads garbage lengths.
    const jpeg = thumbnailData(320, 213, JPEG_PAYLOAD);
    const bytes = psd({ resources: [resource(1036, jpeg.toUint8Array())] });
    const padded = new Uint8Array(bytes.length + 16);
    padded.set(bytes, 16);
    expect(parsePsdThumbnail(padded.subarray(16))?.width).toBe(320);
  });
});
