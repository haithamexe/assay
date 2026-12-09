import zlib from 'node:zlib';

/**
 * The mark (a magnifying glass over a grid of squares) as pictures: the tab icon, and the app's icon in
 * the three shapes the systems want (.ico for Windows, .icns for macOS, a PNG elsewhere). Drawn from the
 * same grid as the demo, so it is always the same mark. A small PNG writer of our own (RGBA, deflated
 * with node:zlib), so nothing is installed for it.
 */

/** `x` is the violet body, `s` the sparkle; `.` is empty. */
export const MARK_GRID = '...xxxxx....|..x.....x...|.x.sss...x..|.xsssss..x..|.x.sss...x..|.x.......x..|..x.....xx..|...xxxxx.xx.|.........xxx|..........xx'.split('|');
export const MARK_COLOURS = { x: '#733bde', s: '#e2e941' } as const;

/** The tab icon: one square per cell. */
export function markSvg(): string {
  let rects = '';
  MARK_GRID.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${c === 's' ? MARK_COLOURS.s : MARK_COLOURS.x}"/>`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" shape-rendering="crispEdges">${rects}</svg>`;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** `rgba` holds width × height × 4 bytes, row by row. */
export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error('A PNG needs a whole width and height.');
  if (rgba.length !== width * height * 4) throw new Error(`Expected ${width * height * 4} bytes of RGBA, got ${rgba.length}.`);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const rgb = (hex: string): [number, number, number] => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

/** The mark at one size: whole squares, centred, transparent around it. A size under 12 is drawn at 12 and cropped to nothing, so the smallest is 16. */
export function markPixels(size: number): Uint8Array {
  const cell = Math.max(1, Math.floor(size / 12));
  const offset = Math.floor((size - cell * 12) / 2);
  const out = new Uint8Array(size * size * 4);
  MARK_GRID.forEach((row, gy) => [...row].forEach((c, gx) => {
    if (c === '.') return;
    const [r, g, b] = rgb(c === 's' ? MARK_COLOURS.s : MARK_COLOURS.x);
    for (let dy = 0; dy < cell; dy++) for (let dx = 0; dx < cell; dx++) {
      const o = ((offset + gy * cell + dy) * size + offset + gx * cell + dx) * 4;
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
    }
  }));
  return out;
}

export const markPng = (size: number): Buffer => encodePng(size, size, markPixels(size));

/** An .ico of PNG images, one per size; Windows (since Vista) picks the one it needs. */
export function icoFile(sizes: number[]): Buffer {
  const images = sizes.map(s => ({ size: s, png: markPng(s) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, png }) => {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map(i => i.png)]);
}

/** The ICNS image types that hold a PNG, by pixel size. */
export const ICNS_TYPES: Array<[string, number]> = [['icp4', 16], ['icp5', 32], ['ic11', 32], ['icp6', 64], ['ic12', 64], ['ic07', 128], ['ic08', 256], ['ic13', 256], ['ic09', 512], ['ic14', 512], ['ic10', 1024]];

/** A macOS .icns: "icns", its length, then each image as its type, its length and the PNG (all big-endian). */
export function icnsFile(): Buffer {
  const cache = new Map<number, Buffer>();
  const parts = ICNS_TYPES.map(([type, size]) => {
    const png = cache.get(size) ?? markPng(size);
    cache.set(size, png);
    const head = Buffer.alloc(8);
    head.write(type, 0, 4, 'ascii');
    head.writeUInt32BE(8 + png.length, 4);
    return Buffer.concat([head, png]);
  });
  const head = Buffer.alloc(8);
  head.write('icns', 0, 4, 'ascii');
  head.writeUInt32BE(8 + parts.reduce((n, p) => n + p.length, 0), 4);
  return Buffer.concat([head, ...parts]);
}
