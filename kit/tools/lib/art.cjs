// Pictures for the calculator. Each PNG becomes 8-bit pixels with its own 256-colour RGB565
// palette, and the pictures are packed into shared picture files of at most 60,000 bytes.
// This is a line-for-line port of the scripts that built the original Alder Ridge picture
// files, and gives those files back byte for byte.
"use strict";
const { readPng } = require("./png.cjs");
const { sha256 } = require("./tifile.cjs");
const IMAGE_HEADER = 608, ART_FILE_LIMIT = 60000, DIRECTORY = 16, ENTRY = 12, MAX_ART_FILES = 9;
const rgb565 = (r, g, b) => ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);

// Every picture the game declares, in a fixed order: backgrounds, then cast portraits. A
// picture's number never depends on which stories use it.
function artRegistry(game) {
  const entries = [
    ...game.backgrounds.map(b => ({ kind: "background", key: b.key, file: b.file })),
    ...game.cast.filter(m => m.portrait).map(m => ({ kind: "portrait", key: m.label, file: m.portrait })),
  ];
  return entries.map((entry, i) => ({ ...entry, globalId: i + 1 }));
}

function encodeImage({ kind, globalId, file }, source) {
  const png = readPng(source, file), assetSha = sha256(source);
  if (png.width < 1 || png.width > 160 || png.height < 1) throw new Error(`${file}: ${png.width}x${png.height} cannot be drawn; a picture is at most 160 wide`);
  const frequencies = new Map(), colors = new Uint16Array(png.width * png.height);
  for (let i = 0; i < colors.length; i++) { const c = rgb565(png.data[i * 4], png.data[i * 4 + 1], png.data[i * 4 + 2]); colors[i] = c; frequencies.set(c, (frequencies.get(c) || 0) + 1); }
  const palette = [...frequencies].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 256).map(x => x[0]);
  while (palette.length < 256) palette.push(0);
  const pixels = Buffer.alloc(colors.length);
  for (let i = 0; i < colors.length; i++) {
    let best = 0, dist = Infinity; const r = (colors[i] >> 11) & 31, g = (colors[i] >> 5) & 63, b = colors[i] & 31;
    for (let j = 0; j < palette.length; j++) { const q = palette[j], dr = r - ((q >> 11) & 31), dg = g - ((q >> 5) & 63), db = b - (q & 31), d = dr * dr + dg * dg + db * db; if (d < dist) { dist = d; best = j; if (d === 0) break; } }
    pixels[i] = best;
  }
  const h = Buffer.alloc(IMAGE_HEADER);
  h.write("STIRIM3", 0, "ascii"); h.writeUInt16LE(3, 8); h.writeUInt8(globalId, 18); h.writeUInt8(kind === "background" ? 1 : 2, 19);
  h.writeUInt16LE(png.width, 20); h.writeUInt16LE(png.height, 22); h.writeUInt32LE(pixels.length, 24);
  Buffer.from(assetSha, "hex").copy(h, 28); Buffer.from(sha256(pixels), "hex").copy(h, 60);
  palette.forEach((c, i) => h.writeUInt16LE(c, 92 + i * 2));
  return { bytes: Buffer.concat([h, pixels]), assetSha, width: png.width, height: png.height, colours: frequencies.size };
}

// used: Set of "background:key" / "portrait:label". readFile(path) returns the PNG bytes.
// Returns { files: [{ number, name, payload }], manifest, notes }.
function buildArt(game, used, readFile) {
  const registry = artRegistry(game), images = registry.filter(entry => used.has(`${entry.kind}:${entry.key}`)), notes = [];
  for (const key of used) if (!images.some(entry => `${entry.kind}:${entry.key}` === key)) throw new Error(`a story uses ${key.replace(":", " \"")}" but game.json does not list a picture for it`);
  const banks = [];
  let current = null;
  for (const entry of images) {
    const image = encodeImage(entry, readFile(entry.file));
    if (DIRECTORY + ENTRY + image.bytes.length > ART_FILE_LIMIT) throw new Error(`${entry.file}: ${image.width}x${image.height} is too large for one picture file; keep width x height under 59,000`);
    if (entry.kind === "background" && (image.width !== 160 || image.height !== 80)) notes.push(`${entry.file} is ${image.width}x${image.height}; backgrounds are drawn in a 160x80 space, so it will be stretched`);
    if (entry.kind === "portrait" && image.width !== image.height) notes.push(`${entry.file} is ${image.width}x${image.height}; portraits are drawn in a square 74x74 space, so it will be stretched`);
    const size = current ? current.size + ENTRY + image.bytes.length : DIRECTORY + ENTRY + image.bytes.length;
    if (!current || size > ART_FILE_LIMIT) { current = { bank: banks.length + 1, images: [], size: DIRECTORY + ENTRY + image.bytes.length }; banks.push(current); }
    else current.size = size;
    current.images.push({ entry, image });
  }
  if (banks.length > MAX_ART_FILES) throw new Error(`the pictures need ${banks.length} picture files; the calculator program reads at most ${MAX_ART_FILES}. Use fewer or smaller pictures`);
  const manifest = { banks: [] }, files = [];
  for (const bank of banks) {
    const name = `${game.art_prefix}ART${bank.bank}`, header = Buffer.alloc(DIRECTORY + bank.images.length * ENTRY);
    header.write("STIRART1", 0, "ascii"); header.writeUInt16LE(1, 8); header.writeUInt8(bank.bank, 10); header.writeUInt8(bank.images.length, 11);
    let offset = header.length; const entries = [];
    bank.images.forEach(({ entry, image }, i) => {
      const o = DIRECTORY + i * ENTRY;
      header.writeUInt8(entry.globalId, o); header.writeUInt8(entry.kind === "background" ? 1 : 2, o + 1); header.writeUInt32LE(offset, o + 4); header.writeUInt32LE(image.bytes.length, o + 8);
      entries.push({ global_id: entry.globalId, kind: entry.kind, key: entry.key, file: entry.file, asset_sha256: image.assetSha, offset, length: image.bytes.length });
      offset += image.bytes.length;
    });
    const payload = Buffer.concat([header, ...bank.images.map(x => x.image.bytes)]);
    manifest.banks.push({ name, bank: bank.bank, entries });
    files.push({ number: bank.bank, name, payload });
  }
  return { files, manifest, notes };
}
module.exports = { artRegistry, buildArt, rgb565, ART_FILE_LIMIT };
