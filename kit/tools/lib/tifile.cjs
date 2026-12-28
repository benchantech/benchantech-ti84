// Calculator file wrappers and a plain zip writer. No dependencies.
//
// An AppVar file (.8xv) is the payload inside TI's variable file wrapper. The bytes written
// here are the same bytes CE toolchain v15.0's convbin writes for
//   convbin -j bin -k 8xv -r -n NAME      (-r: stored in the calculator's Archive)
// which is how the original Alder Ridge files were made, and wrapping their
// contents again with this code gives those files back exactly.
"use strict";
const { createHash } = require("node:crypto");
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const TI_NAME = /^[A-Z][A-Z0-9]{0,7}$/;

function appVar(name, payload) {
  if (!TI_NAME.test(name)) throw new Error(`"${name}" is not a calculator variable name (a capital letter, then up to 7 capitals or digits)`);
  if (payload.length > 65505) throw new Error(`${name}: ${payload.length} bytes is too large for one calculator variable`);
  const varLen = payload.length + 2, entry = Buffer.alloc(17 + 2 + payload.length);
  entry.writeUInt16LE(13, 0); entry.writeUInt16LE(varLen, 2); entry[4] = 0x15; entry.write(name, 5, "ascii");
  entry[13] = 0; entry[14] = 0x80; entry.writeUInt16LE(varLen, 15); entry.writeUInt16LE(payload.length, 17);
  Buffer.from(payload).copy(entry, 19);
  const head = Buffer.alloc(55); head.write("**TI83F*", 0, "latin1"); head[8] = 0x1a; head[9] = 0x0a; head[10] = 0x00;
  head.writeUInt16LE(entry.length, 53);
  let sum = 0; for (const b of entry) sum = (sum + b) & 0xffff;
  const tail = Buffer.alloc(2); tail.writeUInt16LE(sum, 0);
  return Buffer.concat([head, entry, tail]);
}

// Reads any single-variable calculator file back: { name, type, archived, payload }.
function readTiFile(bytes, label = "file") {
  if (bytes.length < 76 || bytes.toString("latin1", 0, 8) !== "**TI83F*") throw new Error(`${label}: not a calculator file`);
  const dataLen = bytes.readUInt16LE(53);
  if (55 + dataLen + 2 !== bytes.length) throw new Error(`${label}: length field does not match the file`);
  let sum = 0; for (let i = 55; i < 55 + dataLen; i++) sum = (sum + bytes[i]) & 0xffff;
  if (sum !== bytes.readUInt16LE(55 + dataLen)) throw new Error(`${label}: checksum does not match`);
  const headLen = bytes.readUInt16LE(55), varLen = bytes.readUInt16LE(57), type = bytes[59];
  const name = bytes.toString("latin1", 60, 68).replace(/\0+$/, "");
  const at = 55 + 4 + headLen, size = bytes.readUInt16LE(at);
  if (size + 2 !== varLen) throw new Error(`${label}: variable size fields disagree`);
  return { name, type, archived: headLen >= 13 && (bytes[69] & 0x80) !== 0, payload: bytes.subarray(at + 2, at + 2 + size) };
}

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
// Zip with stored (uncompressed) entries and a fixed date, so the same files always give the
// same zip. files: [{ name, data }], written in the order given.
function makeZip(files) {
  const DOS_TIME = 0, DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 28, locals = [], centrals = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8"), data = Buffer.from(file.data), crc = crc32(data);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(DOS_TIME, 10); local.writeUInt16LE(DOS_DATE, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0, 10);
    central.writeUInt16LE(DOS_TIME, 12); central.writeUInt16LE(DOS_DATE, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, name, data); centrals.push(central, name); offset += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}
module.exports = { appVar, readTiFile, makeZip, crc32, sha256, TI_NAME };
