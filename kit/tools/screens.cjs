#!/usr/bin/env node
// Shows what the game looks like: plays it with the calculator program's own code (the
// browser build of STORY, player/story-player.wasm) and saves the screens it draws as PNGs.
//
//   node tools/screens.cjs games/my-game              writes out/my-game/screens/*.png
//   options: --out <folder>   where to write
//            --scale 1|2|3    size of the pictures (default 2: 640 by 480)
//            --max <n>        most screens per story (default 80)
//
// For each story it plays a couple of dozen times (always the first choice, always the
// second, and so on, then some fixed mixes) and saves each different screen once. Most
// screens of a small story turn up; it is a look, not the check. The check that walks every
// path is in make-cartridge.cjs.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { deflateSync } = require("node:zlib");
const { buildGame } = require("./make-cartridge.cjs");
const { readTiFile, crc32 } = require("./lib/tifile.cjs");
const TiEngine = require("./lib/engine.js");
const KIT = path.resolve(__dirname, "..");

function png(lcd, scale) {
  const W = 320 * scale, H = 240 * scale, raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    const row = y * (1 + W * 3); raw[row] = 0;
    for (let x = 0; x < W; x++) {
      const v = lcd[((y / scale) | 0) * 320 + ((x / scale) | 0)], r = v >> 11, g = (v >> 5) & 63, b = v & 31, o = row + 1 + x * 3;
      raw[o] = (r << 3) | (r >> 2); raw[o + 1] = (g << 2) | (g >> 4); raw[o + 2] = (b << 3) | (b >> 2);
    }
  }
  const chunk = (type, data) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, "latin1"); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0); return Buffer.concat([head, data, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

function main(argv) {
  const args = argv.slice(2), flag = name => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
  const outArg = flag("--out"), scale = Math.min(3, Math.max(1, Number(flag("--scale") ?? 2) | 0)), max = Number(flag("--max") ?? 80) | 0, dir = args[0];
  if (!dir) { console.error("usage: node tools/screens.cjs <game folder> [--out <folder>] [--scale 1|2|3] [--max <n>]"); return 2; }
  const built = buildGame(path.resolve(dir));
  if (!built.ok) { console.log("NOT BUILT. Fix these first (node tools/make-cartridge.cjs shows the same list):"); for (const e of built.errors) console.log(`  - ${e}`); return 1; }
  const outDir = path.resolve(outArg ?? path.join("out", built.game.id, "screens"));
  fs.mkdirSync(outDir, { recursive: true });
  for (const name of fs.readdirSync(outDir)) if (/^\d\d-.*\.png$/.test(name)) fs.unlinkSync(path.join(outDir, name));
  const module = new WebAssembly.Module(fs.readFileSync(path.join(KIT, "player", "story-player.wasm")));
  const vars = built.files.filter(f => f.file.endsWith(".8xv")).map(f => readTiFile(f.data, f.file));
  const key = names => TiEngine.keyState(names);
  const start = () => { const e = new TiEngine(module); for (const v of vars) e.addVar(v.name, v.payload); e.start(); return e; };
  const tap = (e, k) => { e.pushKeys(key([k])); e.pushKeys(key([])); };
  const hash = e => e.lcdHash();
  let written = 0;
  const save = (e, name) => { fs.writeFileSync(path.join(outDir, name), png(e.lcd, scale)); written++; };
  { const e = start(); save(e, "00-title.png"); }
  built.game.stories.forEach((story, tile) => {
    const seen = new Set(), tag = String(tile + 1).padStart(2, "0"); let count = 0;
    // Plays 1 to 9: always that choice number. Plays 10 to 21: a fixed mix of choice numbers.
    let mix = 12345;
    const mixed = () => { mix = (Math.imul(mix, 1103515245) + 12345) >>> 0; return 1 + ((mix >>> 16) % 3); };
    for (let policy = 1; policy <= 21 && count < max; policy++) {
      const e = start(), title = hash(e); let fresh = 0;
      for (let i = 0; i < tile % 4; i++) tap(e, "right");
      for (let i = 0; i < (tile >> 2); i++) tap(e, "down");
      const onTile = hash(e);
      tap(e, "enter");
      for (let step = 0; step < 600 && e.status === "waiting" && count < max; step++) {
        const h = hash(e);
        if (step && (h === onTile || h === title)) break; // the ending returned to the title screen
        if (!seen.has(h)) { seen.add(h); fresh++; count++; save(e, `${tag}-${story.tile.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${String(count).padStart(3, "0")}.png`); }
        tap(e, step % 2 === 1 ? "enter" : String(policy <= 9 ? policy : mixed()));
      }
      if (!fresh && policy > 1 && policy <= 9) policy = 9; // higher choice numbers lead nowhere new: go on to the mixes
    }
    console.log(`story ${story.number} ${story.tile}: ${count} different screens saved${count >= max ? ` (stopped at --max ${max})` : ""}`);
  });
  console.log(`\n${written} pictures in ${path.relative(process.cwd(), outDir)}  (${320 * scale} by ${240 * scale}; the calculator's screen is 320 by 240)`);
  return 0;
}
if (require.main === module) process.exitCode = main(process.argv);
