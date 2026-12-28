/* Calculator file helpers: read a .8xv/.8xp file, fingerprint bytes (SHA-256), and write a plain
   .zip. Works in a page (window.TiFiles) and in Node (module.exports). */
(function (root) {
  "use strict";

  /* A TI-83 Plus family link file: 55-byte header, one variable entry, 16-bit checksum.
     Returns the variable's name, type and data. For programs and AppVars the data starts with
     a 2-byte size word; `content` is what follows it, which is what the calculator stores. */
  function parseTiFile(bytes) {
    var sig = "**TI83F*", i, sum = 0;
    if (bytes.length < 74) throw new Error("file too short");
    for (i = 0; i < 8; i++) if (bytes[i] !== sig.charCodeAt(i)) throw new Error("not a calculator file");
    if (bytes[8] !== 0x1a || bytes[9] !== 0x0a) throw new Error("bad header");
    var dataLen = bytes[53] | (bytes[54] << 8);
    if (55 + dataLen + 2 !== bytes.length) throw new Error("length field does not match file size");
    for (i = 55; i < 55 + dataLen; i++) sum = (sum + bytes[i]) & 0xffff;
    if (sum !== (bytes[55 + dataLen] | (bytes[56 + dataLen] << 8))) throw new Error("checksum does not match");
    var entryHeader = bytes[55] | (bytes[56] << 8);
    if (entryHeader !== 13) throw new Error("unsupported entry header");
    var varLen = bytes[57] | (bytes[58] << 8), type = bytes[59], name = "";
    for (i = 0; i < 8 && bytes[60 + i]; i++) name += String.fromCharCode(bytes[60 + i]);
    var version = bytes[68], flag = bytes[69];
    if ((bytes[70] | (bytes[71] << 8)) !== varLen || 17 + varLen !== dataLen) throw new Error("variable length fields disagree");
    var data = bytes.subarray(72, 72 + varLen);
    var size = data[0] | (data[1] << 8);
    if (size + 2 !== varLen) throw new Error("size word does not match");
    return { name: name, type: type, version: version, archived: (flag & 0x80) !== 0, content: data.subarray(2) };
  }
  var TYPE_PROGRAM = 0x05, TYPE_PROTECTED_PROGRAM = 0x06, TYPE_APPVAR = 0x15;

  /* SHA-256 (FIPS 180-4), plain JavaScript so it gives the same answer everywhere. */
  var K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  function sha256(bytes) {
    var h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    var n = bytes.length, total = ((n + 9 + 63) >> 6) << 6, m = new Uint8Array(total), w = new Uint32Array(64), i, t, off;
    m.set(bytes); m[n] = 0x80;
    var bits = n * 8;
    m[total - 4] = (bits >>> 24) & 255; m[total - 3] = (bits >>> 16) & 255; m[total - 2] = (bits >>> 8) & 255; m[total - 1] = bits & 255;
    m[total - 5] = Math.floor(n / 0x20000000) & 255;
    for (off = 0; off < total; off += 64) {
      for (i = 0; i < 16; i++) w[i] = (m[off + i * 4] << 24) | (m[off + i * 4 + 1] << 16) | (m[off + i * 4 + 2] << 8) | m[off + i * 4 + 3];
      for (i = 16; i < 64; i++) {
        var a15 = w[i - 15], a2 = w[i - 2];
        var s0 = ((a15 >>> 7) | (a15 << 25)) ^ ((a15 >>> 18) | (a15 << 14)) ^ (a15 >>> 3);
        var s1 = ((a2 >>> 17) | (a2 << 15)) ^ ((a2 >>> 19) | (a2 << 13)) ^ (a2 >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (t = 0; t < 64; t++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & g);
        var t1 = (hh + S1 + ch + K[t] + w[t]) | 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }
    var out = "";
    for (i = 0; i < 8; i++) out += ("00000000" + h[i].toString(16)).slice(-8);
    return out;
  }

  var crcTable = null;
  function crc32(bytes) {
    var c, i, k;
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (i = 0; i < 256; i++) { c = i; for (k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[i] = c >>> 0; }
    }
    c = 0xffffffff;
    for (i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /* A .zip with every file stored as is (no compression) and one fixed date (27 Dec 2026), so the same files
     always give the same zip bytes. entries: [{ name, bytes }], written in the order given. */
  function makeZip(entries, dosDate, dosTime) {
    var parts = [], central = [], offset = 0, date = dosDate === undefined ? 0x5d9b : dosDate, time = dosTime || 0;
    function u16(v) { return [v & 255, (v >>> 8) & 255]; }
    function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
    entries.forEach(function (e) {
      var name = [], i, crc = crc32(e.bytes), n = e.bytes.length;
      for (i = 0; i < e.name.length; i++) name.push(e.name.charCodeAt(i) & 127);
      var local = [].concat(u32(0x04034b50), u16(10), u16(0), u16(0), u16(time), u16(date), u32(crc), u32(n), u32(n), u16(name.length), u16(0), name);
      central.push([].concat(u32(0x02014b50), u16(20), u16(10), u16(0), u16(0), u16(time), u16(date), u32(crc), u32(n), u32(n), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name));
      parts.push(Uint8Array.from(local), e.bytes);
      offset += local.length + n;
    });
    var cdSize = 0;
    central.forEach(function (c) { parts.push(Uint8Array.from(c)); cdSize += c.length; });
    parts.push(Uint8Array.from([].concat(u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cdSize), u32(offset), u16(0))));
    var total = 0, out, at = 0;
    parts.forEach(function (p) { total += p.length; });
    out = new Uint8Array(total);
    parts.forEach(function (p) { out.set(p, at); at += p.length; });
    return out;
  }

  /* Lists a .zip's files: [{ name, method, data, size }]. method 0 is stored (data is the file),
     8 is deflated (data must be inflated to size bytes). Anything else is left for the caller to refuse. */
  function listZip(bytes) {
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), end = -1, i, out = [];
    for (i = bytes.length - 22; i >= 0 && i >= bytes.length - 65557; i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error("not a zip file");
    var count = view.getUint16(end + 10, true), at = view.getUint32(end + 16, true);
    for (i = 0; i < count; i++) {
      if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new Error("the zip's file list is damaged");
      var method = view.getUint16(at + 10, true), comp = view.getUint32(at + 20, true), size = view.getUint32(at + 24, true);
      var nameLen = view.getUint16(at + 28, true), extra = view.getUint16(at + 30, true), comment = view.getUint16(at + 32, true), local = view.getUint32(at + 42, true), name = "", k;
      for (k = 0; k < nameLen; k++) name += String.fromCharCode(bytes[at + 46 + k]);
      if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new Error("the zip is damaged at " + name);
      var start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      if (start + comp > bytes.length) throw new Error("the zip is cut short at " + name);
      out.push({ name: name, method: method, data: bytes.subarray(start, start + comp), size: size });
      at += 46 + nameLen + extra + comment;
    }
    return out;
  }
  function fromBase64(text) {
    if (typeof atob === "function") {
      var bin = atob(text), out = new Uint8Array(bin.length), i;
      for (i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(text, "base64"));
  }

  var api = { parseTiFile: parseTiFile, sha256: sha256, crc32: crc32, makeZip: makeZip, listZip: listZip, fromBase64: fromBase64,
    TYPE_PROGRAM: TYPE_PROGRAM, TYPE_PROTECTED_PROGRAM: TYPE_PROTECTED_PROGRAM, TYPE_APPVAR: TYPE_APPVAR };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TiFiles = api;
})(typeof self !== "undefined" ? self : this);
