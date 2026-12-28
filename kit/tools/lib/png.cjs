// Reads a PNG into { width, height, data } with data as RGBA bytes, using only Node's zlib.
// Handles 8-bit greyscale, RGB, palette, greyscale+alpha and RGBA, not interlaced. Anything
// else stops with a message, so a picture is never decoded differently without saying so.
"use strict";
const { inflateSync } = require("node:zlib");
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function readPng(buf, name = "picture") {
  if (buf.length < 8 || buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error(`${name}: not a PNG file`);
  let pos = 8, ihdr = null, plte = null; const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString("latin1", pos + 4, pos + 8), body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") ihdr = body; else if (type === "PLTE") plte = body; else if (type === "IDAT") idat.push(body); else if (type === "IEND") break;
    pos += 12 + len; // every other chunk (text, physical size, colour notes) changes no pixel
  }
  if (!ihdr) throw new Error(`${name}: PNG has no header`);
  const width = ihdr.readUInt32BE(0), height = ihdr.readUInt32BE(4), depth = ihdr[8], color = ihdr[9], interlace = ihdr[12];
  if (depth !== 8 || interlace !== 0 || !(color in CHANNELS)) throw new Error(`${name}: save it as an ordinary 8-bit PNG, not interlaced (this one is ${depth}-bit, colour type ${color}${interlace ? ", interlaced" : ""})`);
  if (color === 3 && !plte) throw new Error(`${name}: palette PNG without a palette`);
  const bpp = CHANNELS[color], stride = width * bpp, raw = inflateSync(Buffer.concat(idat));
  if (raw.length !== height * (stride + 1)) throw new Error(`${name}: unexpected image data length`);
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], inRow = y * (stride + 1) + 1, outRow = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[outRow + x - bpp] : 0, b = y ? px[outRow - stride + x] : 0, c = x >= bpp && y ? px[outRow - stride + x - bpp] : 0;
      let v = raw[inRow + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else if (f !== 0) throw new Error(`${name}: bad PNG row filter`);
      px[outRow + x] = v & 255;
    }
  }
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    let r, g, b, a = 255;
    if (color === 2 || color === 6) { r = px[i * bpp]; g = px[i * bpp + 1]; b = px[i * bpp + 2]; if (color === 6) a = px[i * bpp + 3]; }
    else if (color === 3) { const k = px[i] * 3; if (k + 2 >= plte.length) throw new Error(`${name}: palette index out of range`); r = plte[k]; g = plte[k + 1]; b = plte[k + 2]; }
    else { r = g = b = px[i * bpp]; if (color === 4) a = px[i * bpp + 1]; }
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = a;
  }
  return { width, height, data };
}
module.exports = { readPng };
