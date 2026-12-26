import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { sanitisePNG } from '../src/png.ts';

function chunk(type, data) {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length);
  bytes.write(type, 4);
  bytes.set(data, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}

function png(raw, bpp, metadata = false) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(3);
  header.writeUInt32BE(5, 4);
  header[8] = 8;
  header[9] = bpp === 4 ? 6 : 2;
  const data = deflateSync(raw);
  return new Uint8Array(Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    ...(metadata ? [chunk('tEXt', Buffer.from('Title\0Fixture'))] : []),
    chunk('IDAT', data.subarray(0, 3)), chunk('IDAT', data.subarray(3)),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

for (const bpp of [3, 4]) test('PNG validates filters across decoded chunks, bytes per pixel ' + bpp, async t => {
  const stride = 3 * bpp + 1;
  const raw = Buffer.alloc(stride * 5, 255);
  for (let i = 0; i < 5; i++) raw[i * stride] = i;
  const Native = globalThis.DecompressionStream;
  t.after(() => { globalThis.DecompressionStream = Native; });
  // Split real inflated data immediately before, at and after a row boundary.
  let size;
  globalThis.DecompressionStream = class {
    constructor(format) {
      const stream = new Native(format);
      this.writable = stream.writable;
      this.readable = stream.readable.pipeThrough(new TransformStream({
        transform(bytes, controller) {
          for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.subarray(i, i + size));
        },
      }));
    }
  };
  for (size of [stride - 1, stride, stride + 1]) {
    const clean = await sanitisePNG(png(raw, bpp, true));
    assert.deepEqual(clean.bytes, png(raw, bpp));
    for (const row of [0, 1, 4]) {
      const invalid = Buffer.from(raw);
      invalid[row * stride] = 5;
      await assert.rejects(sanitisePNG(png(invalid, bpp)), /Invalid PNG row filter/);
    }
  }
  await assert.rejects(sanitisePNG(png(raw.subarray(1), bpp)), /Invalid PNG row filter/);
  await assert.rejects(sanitisePNG(png(raw.subarray(0, -1), bpp)), /pixel data is incomplete/);
  await assert.rejects(sanitisePNG(png(Buffer.concat([raw, Buffer.of(0)]), bpp)), /size exceeds/);
  const corrupt = png(raw, bpp, true);
  corrupt[42] ^= 1;
  await assert.rejects(sanitisePNG(corrupt), /checksum/);
});
