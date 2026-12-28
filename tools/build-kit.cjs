/* Assembles the maker kit: build/kit/ce-story-kit/ (the folder), build/kit/ce-story-kit.zip, the same
   zip in downloads/, and site/kit/kit.json (the same files for the page, which zips them itself when someone taps
   Download). Run tools/build-web.sh, tools/build-checker.sh and the CEdev build in
   targets/ce-story first. The zip has a fixed date and sorted names, so the same sources
   always give the same zip. */
"use strict";
const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "..");
const { sha256 } = require(path.join(root, "kit/tools/lib/tifile.cjs"));
const KIT = "ce-story-kit";
const entries = [];
const add = (to, from) => entries.push({ to, data: fs.readFileSync(path.join(root, from)) });
function addTree(to, from, keep = () => true) {
  for (const name of fs.readdirSync(path.join(root, from)).sort()) {
    const p = path.join(from, name);
    if (fs.statSync(path.join(root, p)).isDirectory()) addTree(`${to}/${name}`, p, keep); else if (keep(name)) add(`${to}/${name}`, p);
  }
}
/* kit/ is also used in place by the checks, so it keeps a copy of the built player files. */
for (const [to, from] of [["kit/player/STORY.8xp", "targets/ce-story/bin/STORY.8xp"], ["kit/player/story-check.wasm", "build/web/story-check.wasm"], ["kit/player/story-player.wasm", "build/web/story-player.wasm"], ["kit/tools/lib/engine.js", "site/js/engine.js"]]) {
  fs.mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
  fs.copyFileSync(path.join(root, from), path.join(root, to));
}
add("START-HERE-CLAUDE.md", "kit/START-HERE-CLAUDE.md");
add("README.md", "kit/README.md");
add("LICENSE", "LICENSE");
add("LICENSE-CONTENT.md", "kit/LICENSE-CONTENT.md");
add("THIRD-PARTY-NOTICES.txt", "THIRD-PARTY-NOTICES.txt");
addTree("docs", "kit/docs");
addTree("tools", "kit/tools", name => name !== "engine.js");
add("player/STORY.8xp", "targets/ce-story/bin/STORY.8xp");
add("player/story-check.wasm", "build/web/story-check.wasm");
add("player/story-player.wasm", "build/web/story-player.wasm");
add("tools/lib/engine.js", "site/js/engine.js");
addTree("games/starter", "games/starter");
addTree("games/alder-ridge", "games/alder-ridge");
addTree("source/engine/story", "engine/story");
add("source/targets/ce-story/makefile", "targets/ce-story/makefile");
add("source/targets/check/explore.c", "targets/check/explore.c");
add("source/README.md", "kit/source-README.md");

/* Fingerprints the self-test compares against: build both games with the kit as assembled. */
const out = path.join(root, "build/kit", KIT);
const writeAll = list => { for (const e of list) { const p = path.join(out, e.to); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, e.data); } };
writeAll(entries);
const { buildGame } = require(path.join(out, "tools/make-cartridge.cjs"));
const expected = { made_with: "tools/build-kit.cjs", player: {}, games: {} };
for (const name of ["STORY.8xp", "story-check.wasm", "story-player.wasm"]) expected.player[name] = sha256(fs.readFileSync(path.join(out, "player", name)));
for (const id of ["alder-ridge", "starter"]) {
  const built = buildGame(path.join(out, "games", id));
  if (!built.ok) throw new Error(`${id}: ${built.errors.join("; ")}`);
  expected.games[id] = Object.fromEntries(built.files.map(f => [f.file, sha256(f.data)]));
}
/* Alder Ridge's 19 data files against the originals in release/. Picture files must be identical.
   Story files may differ only in the source stamp (story id at 16..23, two fingerprints at
   56..119 of the content) and the file checksum: the public story sources had private project
   details removed, and the stamp is worked out from the source. */
{
  const { readTiFile } = require(path.join(root, "kit/tools/lib/tifile.cjs")), rebuilt = buildGame(path.join(out, "games", "alder-ridge")).files;
  let same = 0, stamped = 0;
  for (const name of fs.readdirSync(path.join(root, "release/alder-ridge")).filter(f => f.endsWith(".8xv")).sort()) {
    const original = fs.readFileSync(path.join(root, "release/alder-ridge", name)), mine = rebuilt.find(f => f.file === name);
    if (!mine || mine.data.length !== original.length) throw new Error(`${name} is not the size of the original`);
    if (mine.data.equals(original)) { same++; continue; }
    const a = readTiFile(original, name).payload, b = readTiFile(mine.data, name).payload;
    if (a.toString("latin1", 0, 7) !== "STIRPK2") throw new Error(`${name} differs from the original`);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && !(i >= 16 && i < 24) && !(i >= 56 && i < 120)) throw new Error(`${name} differs from the original outside the source stamp, at byte ${i}`);
    stamped++;
  }
  console.log(`Alder Ridge against the originals: ${same} files identical, ${stamped} differ only in the source stamp and checksum`);
}
entries.push({ to: "player/EXPECTED.json", data: Buffer.from(JSON.stringify(expected, null, 2) + "\n") });
writeAll(entries.slice(-1));

entries.sort((a, b) => (a.to < b.to ? -1 : a.to > b.to ? 1 : 0));
/* The page's own zip writer makes the zip, so the zip the page hands over is this one. */
const TiFiles = require(path.join(root, "site/js/ti-files.js"));
const zip = Buffer.from(TiFiles.makeZip(entries.map(e => ({ name: `${KIT}/${e.to}`, bytes: new Uint8Array(e.data) }))));
fs.writeFileSync(path.join(root, "build/kit", `${KIT}.zip`), zip);
fs.mkdirSync(path.join(root, "downloads"), { recursive: true });
fs.writeFileSync(path.join(root, "downloads", `${KIT}.zip`), zip); // the copy people download from the repository
fs.mkdirSync(path.join(root, "site/kit"), { recursive: true });
const meta = { name: `${KIT}.zip`, folder: KIT, files: entries.length, bytes: zip.length, sha256: sha256(zip) };
fs.writeFileSync(path.join(root, "site/kit/kit.json"), JSON.stringify(meta, null, 2) + "\n");
/* One array, one record per line: each file of the kit as base64. */
fs.writeFileSync(path.join(root, "site/kit/files.json"), "[\n" + entries.map(e => JSON.stringify({ path: `${KIT}/${e.to}`, b64: e.data.toString("base64") })).join(",\n") + "\n]\n");
console.log(`${KIT}.zip: ${entries.length} files, ${zip.length} bytes, sha256 ${meta.sha256}`);
console.log(`site/kit/files.json: ${fs.statSync(path.join(root, "site/kit/files.json")).size} bytes`);
