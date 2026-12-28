#!/usr/bin/env node
// Makes the calculator files for one story game.
//
//   node tools/make-cartridge.cjs games/my-game            build into out/my-game/
//   node tools/make-cartridge.cjs games/my-game --check    check only, write nothing
//   options: --out <folder>     where to write (default: out)
//            --extras <folder>  every file in this folder (sub-folders too) is added to the
//                               zip under setup/: your INSTRUCTIONS.txt, and the launcher
//                               and library files if you downloaded them
//   Run it from the kit's top folder (the one holding START-HERE-CLAUDE.md).
//   To see the game's real screens as pictures: node tools/screens.cjs games/my-game
//
// It needs only Node.js (18 or newer). Nothing is installed and nothing is downloaded.
// The same game folder always gives the same files, byte for byte.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { appVar, readTiFile, makeZip, sha256 } = require("./lib/tifile.cjs");
const { buildArt, rgb565 } = require("./lib/art.cjs");
const { compileStory, ascii } = require("./lib/pack.cjs");
const { validateGame, validateStory, engineCheck } = require("./lib/check.cjs");

const KIT = path.resolve(__dirname, "..");
const KIT_NAME = "Ben Chan Tech CE story kit 1";
// Licences of the other projects' code inside STORY.8xp. The file goes into every game zip. It is
// in the kit's top folder; in the repository, kit/ sits one level below it.
const NOTICES = [KIT, path.dirname(KIT)].map(dir => path.join(dir, "THIRD-PARTY-NOTICES.txt")).find(p => fs.existsSync(p));

function fileNames(game) {
  return { index: `${game.story_prefix}CART`, story: n => `${game.story_prefix}${String(n).padStart(2, "0")}S`, art: n => `${game.art_prefix}ART${n}` };
}

// The game's index: what the STORY program reads to draw the title screen and find the files.
// Layout: engine/story/cart/cart.h.
function buildIndex(game) {
  const origin = Buffer.from(`${game.id} | by ${game.by ?? "unknown"} | ${KIT_NAME}\0`, "ascii"), out = Buffer.alloc(80 + game.stories.length * 12);
  out.write("STCART1", 0, "ascii"); out[8] = 1; out[9] = game.stories.length;
  out.write(game.story_prefix, 10, "ascii"); out.write(game.art_prefix, 12, "ascii");
  out.write(ascii(game.title).slice(0, 24), 16, "ascii"); out.write(ascii(game.subtitle ?? "").slice(0, 40), 40, "ascii");
  game.stories.forEach((story, i) => {
    const o = 80 + i * 12, hex = Number.parseInt((story.color ?? "#efefef").slice(1), 16);
    out[o] = story.number; out.writeUInt16LE(rgb565((hex >> 16) & 255, (hex >> 8) & 255, hex & 255), o + 2); out.write(ascii(story.tile).slice(0, 8), o + 4, "ascii");
  });
  return Buffer.concat([out, origin]);
}

// Builds everything in memory. Returns { ok, errors, warnings, files, report }.
function buildGame(dir) {
  const errors = [], warnings = [];
  const gamePath = path.join(dir, "game.json");
  if (!fs.existsSync(gamePath)) return { ok: false, errors: [`${gamePath} was not found. A game folder holds game.json, stories/ and (if it has pictures) art/`], warnings };
  let game;
  try { game = JSON.parse(fs.readFileSync(gamePath, "utf8")); } catch (e) { return { ok: false, errors: [`game.json is not valid JSON: ${e.message}`], warnings }; }
  const g = validateGame(game, dir); errors.push(...g.errors); warnings.push(...g.warnings);
  if (errors.length) return { ok: false, errors, warnings };

  const stories = [], notes = [];
  for (const entry of [...game.stories].sort((a, b) => a.number - b.number)) {
    const bytes = fs.readFileSync(path.join(dir, entry.file));
    let route;
    try { route = JSON.parse(bytes); } catch (e) { errors.push(`${entry.file} is not valid JSON: ${e.message}`); continue; }
    const v = validateStory(route, game, entry.file); errors.push(...v.errors); notes.push(...v.warnings);
    stories.push({ entry, number: entry.number, bytes, route, where: entry.file });
  }
  // One odd character can be in hundreds of places, so each kind of note is given once.
  const grouped = new Map();
  for (const n of notes) { const g = grouped.get(n.message); if (g) g.count++; else grouped.set(n.message, { at: n.at, count: 1 }); }
  for (const [message, g] of grouped) warnings.push(g.count === 1 ? `${g.at}: ${message}` : `${message} (${g.count} places, first in ${g.at})`);
  if (errors.length) return { ok: false, errors, warnings };
  // The title screen shows the tiles in game.json order.
  const tiles = game.stories;

  const used = new Set();
  for (const { route } of stories) for (const scene of route.scenes) {
    if (scene.background) used.add(`background:${scene.background}`);
    for (const turn of scene.turns) {
      if (turn.background) used.add(`background:${turn.background}`);
      for (const speaker of Object.values(turn.portraits ?? {})) { const label = speaker && route.speakers[speaker]?.portrait; if (label) used.add(`portrait:${label}`); }
    }
  }
  const names = fileNames(game), files = [], report = { game: game.id, title: game.title, kit: KIT_NAME, stories: [], pictures: [], files: [] };
  let art;
  try { art = buildArt(game, used, file => fs.readFileSync(path.join(dir, file))); } catch (e) { return { ok: false, errors: [e.message], warnings }; }
  warnings.push(...art.notes);
  for (const file of art.files) files.push({ name: file.name, payload: file.payload, kind: "pictures" });
  for (const bank of art.manifest.banks) for (const e of bank.entries) report.pictures.push({ kind: e.kind, key: e.key, source: e.file, in_file: bank.name });
  for (const story of stories) {
    try {
      const c = compileStory({ route: story.route, routeBytes: story.bytes, game, art: art.manifest, where: story.where });
      files.push({ name: names.story(story.number), payload: c.payload, kind: "story" });
      report.stories.push({ number: story.number, tile: story.entry.tile, source: story.where, file: names.story(story.number), story_id: c.pack_id, ...c.counts });
    } catch (e) { errors.push(e.message); }
  }
  if (errors.length) return { ok: false, errors, warnings };
  files.push({ name: names.index, payload: buildIndex({ ...game, stories: tiles }), kind: "index" });

  // The real program's code reads the finished files and plays every path.
  const checker = path.join(KIT, "player", "story-check.wasm");
  const check = engineCheck(fs.readFileSync(checker), files, stories);
  errors.push(...check.problems);
  for (const result of check.results) Object.assign(report.stories.find(s => s.number === result.number) ?? {}, { checked: result });
  if (errors.length) return { ok: false, errors, warnings, report };

  const player = fs.readFileSync(path.join(KIT, "player", "STORY.8xp"));
  const out = [{ file: "STORY.8xp", data: player, kind: "program" }, ...files.map(f => ({ file: `${f.name}.8xv`, data: appVar(f.name, f.payload), kind: f.kind }))];
  for (const f of out) { readTiFile(f.data, f.file); report.files.push({ file: f.file, kind: f.kind, bytes: f.data.length, sha256: sha256(f.data) }); }
  return { ok: true, errors, warnings, game, files: out, report };
}

function readme(game, report) {
  const list = report.files.map(f => `  ${f.file.padEnd(14)} ${String(f.bytes).padStart(6)} bytes  ${f.kind}`).join("\n");
  return `${game.title}
${game.by ? `by ${game.by}\n` : ""}${game.credits ? `${game.credits}\n` : ""}
A story game for the TI-84 Plus CE (also TI-84 Plus CE Python and TI-83 Premium CE).
These files have been checked by the program's own code on a computer. They have not
been run on a calculator by whoever made this zip unless they tell you so.

SEND THESE ${report.files.length} FILES TO THE CALCULATOR

${list}

STORY.8xp is the program; the others are the game's data. All of them are marked to be
stored in the calculator's Archive memory, where a RAM reset does not remove them.

WHAT THE CALCULATOR NEEDS FIRST

1. The CE C libraries (a free file called clibs.8xg), sent to the calculator once.
     https://github.com/CE-Programming/libraries/releases/latest
2. On calculator OS 5.5 or newer: arTIfiCE, which lets the calculator start programs
   like this one. Which version you need, and its steps, depend on your OS version.
   Read the official page; it changes when TI releases a new OS.
     https://yvantt.github.io/arTIfiCE
   To see your OS version: press 2nd, then +, then 1 (About).
3. TI Connect CE on a computer, and the USB cable, to send files.
     https://education.ti.com/en/products/computer-software/ti-connect-ce-sw

If this zip has a setup folder, start with setup/INSTRUCTIONS.txt: it was written for
your calculator when the zip was made. Files in setup/ other than the instructions are
other people's work, fetched from the pages above for your own use.

SEND AND PLAY

1. Connect the calculator and open TI Connect CE.
2. Drag all ${report.files.length} files onto the calculator in TI Connect CE and send them.
3. Start the program STORY the way the arTIfiCE page describes for your OS version.
4. Keys: arrows move, enter opens and goes on, 1 to 9 pick a choice, clear goes back
   and then quits.

If the title screen says NOT INSTALLED, that story's file is missing: send all the
files again. If it says BANK ERROR, a file is damaged or from another version of the
game: send all the files again from one zip.

Fingerprints of the files are in SHA256SUMS.txt.
STORY.8xp contains parts of other projects; their licences are in THIRD-PARTY-NOTICES.txt.
Keep that file with the program if you pass this on.
Not made or endorsed by Texas Instruments.
Made with the ${KIT_NAME}.
`;
}

function main(argv) {
  const args = argv.slice(2), flag = name => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
  const outRoot = flag("--out") ?? "out", extras = flag("--extras"), checkOnly = args.includes("--check"), dir = args.find(a => !a.startsWith("--"));
  if (!dir) { console.error("usage: node tools/make-cartridge.cjs <game folder> [--check] [--out <folder>] [--extras <folder>]"); return 2; }
  const result = buildGame(path.resolve(dir));
  for (const w of result.warnings) console.log(`note: ${w}`);
  if (!result.ok) { console.log(`\nNOT BUILT. ${result.errors.length} thing${result.errors.length === 1 ? "" : "s"} to fix:`); for (const e of result.errors) console.log(`  - ${e}`); return 1; }
  const { game, files, report } = result;
  for (const s of report.stories) console.log(`story ${String(s.number).padStart(2)} ${s.tile.padEnd(8)} ${s.file}  ${s.scenes} scenes, ${s.choices} choices, ${s.checked.endings} ending${s.checked.endings === 1 ? "" : "s"}, ${s.checked.states} states walked, ${s.checked.screens_of_text} screens of text drawn`);
  console.log(`checked by the calculator program's own code: every story opens, every page and choice draws, every ending can be reached`);
  if (checkOnly) { console.log("check only: nothing written"); return 0; }
  if (!NOTICES) { console.log("\nNOT BUILT. THIRD-PARTY-NOTICES.txt is missing from the kit's top folder. It has to travel with STORY.8xp"); return 1; }
  const notices = fs.readFileSync(NOTICES);
  const outDir = path.resolve(outRoot, game.id), filesDir = path.join(outDir, "files");
  fs.mkdirSync(filesDir, { recursive: true });
  const zipFiles = [{ name: "README.txt", data: Buffer.from(readme(game, report)) }];
  for (const f of files) { fs.writeFileSync(path.join(filesDir, f.file), f.data); zipFiles.push({ name: f.file, data: f.data }); }
  const sums = files.map(f => `${sha256(f.data)}  ${f.file}`).join("\n") + "\n";
  zipFiles.push({ name: "SHA256SUMS.txt", data: Buffer.from(sums) }, { name: "THIRD-PARTY-NOTICES.txt", data: notices });
  if (extras) {
    if (!fs.existsSync(extras) || !fs.statSync(extras).isDirectory()) { console.log(`\nNOT BUILT. The --extras folder "${extras}" was not found. Give the folder that holds INSTRUCTIONS.txt, relative to where you run the tool`); return 1; }
    const walk = (dir, prefix) => { for (const name of fs.readdirSync(dir).sort()) { const p = path.join(dir, name); if (fs.statSync(p).isDirectory()) walk(p, `${prefix}${name}/`); else zipFiles.push({ name: `setup/${prefix}${name}`, data: fs.readFileSync(p) }); } };
    const before = zipFiles.length; walk(extras, "");
    const added = zipFiles.slice(before).map(f => f.name);
    console.log(`added to the zip from ${extras}: ${added.length ? added.join(", ") : "nothing (the folder is empty)"}`);
    if (!added.includes("setup/INSTRUCTIONS.txt")) console.log("note: there is no INSTRUCTIONS.txt in the extras folder; the README in the zip tells people to start with setup/INSTRUCTIONS.txt");
  }
  const zip = makeZip(zipFiles), zipName = `${game.id}-ti84ce.zip`;
  fs.writeFileSync(path.join(outDir, zipName), zip);
  fs.writeFileSync(path.join(outDir, "README.txt"), readme(game, report));
  fs.writeFileSync(path.join(outDir, "SHA256SUMS.txt"), sums);
  fs.writeFileSync(path.join(outDir, "THIRD-PARTY-NOTICES.txt"), notices);
  report.zip = { file: zipName, bytes: zip.length, sha256: sha256(zip) };
  fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(`\nBUILT ${path.relative(process.cwd(), path.join(outDir, zipName))}  (${zip.length} bytes, ${files.length} calculator files)`);
  console.log(`sha256 ${report.zip.sha256}`);
  return 0;
}
if (require.main === module) process.exitCode = main(process.argv);
module.exports = { buildGame, buildIndex, fileNames, readme };
