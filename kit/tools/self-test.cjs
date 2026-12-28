#!/usr/bin/env node
// Rebuilds the two games that come with the kit and compares every file with its recorded
// fingerprint (player/EXPECTED.json). Matching them shows the tools
// work here as they did for the kit's author. README.md says how the Alder Ridge files built
// here relate to the original ones that ran on a TI-84 Plus CE. Also checks that a broken game is refused.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildGame } = require("./make-cartridge.cjs");
const { sha256 } = require("./lib/tifile.cjs");
const kit = path.resolve(__dirname, "..");
const expected = JSON.parse(fs.readFileSync(path.join(kit, "player", "EXPECTED.json"), "utf8"));
let bad = 0, files = 0;
const line = (ok, text) => { console.log(`${ok ? "ok  " : "FAIL"} ${text}`); if (!ok) bad++; };

for (const name of ["STORY.8xp", "story-check.wasm", "story-player.wasm"]) line(sha256(fs.readFileSync(path.join(kit, "player", name))) === expected.player[name], `player/${name} is the recorded file`);
for (const [id, want] of Object.entries(expected.games)) {
  const built = buildGame(path.join(kit, "games", id));
  if (!built.ok) { line(false, `${id}: ${built.errors.join("; ")}`); continue; }
  const got = Object.fromEntries(built.files.map(f => [f.file, sha256(f.data)]));
  const same = Object.keys(want).length === Object.keys(got).length && Object.keys(want).every(f => want[f] === got[f]);
  files += Object.keys(got).length;
  line(same, `${id}: ${Object.keys(got).length} files rebuilt${same ? ", every fingerprint matches" : ""}`);
  if (!same) for (const f of Object.keys(want)) if (want[f] !== got[f]) console.log(`       ${f} differs`);
}
// A game with a dead end must be refused, by the calculator program's own code.
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kit-selftest-")), dir = path.join(tmp, "broken");
  fs.mkdirSync(path.join(dir, "stories"), { recursive: true });
  const game = JSON.parse(fs.readFileSync(path.join(kit, "games", "starter", "game.json"), "utf8"));
  const story = JSON.parse(fs.readFileSync(path.join(kit, "games", "starter", game.stories[0].file), "utf8"));
  const decide = story.scenes.find(s => s.id === "decide");
  decide.choices = decide.choices.filter(c => c.id === "c_garden"); // now nothing is on offer unless Pip was asked
  fs.writeFileSync(path.join(dir, "game.json"), JSON.stringify(game));
  fs.writeFileSync(path.join(dir, game.stories[0].file), JSON.stringify(story));
  const built = buildGame(dir);
  line(!built.ok && built.errors.some(e => /gets stuck/.test(e)), "a story with a dead end is refused");
}
console.log(bad ? `\nSELF-TEST FAILED (${bad})` : `\nSELF-TEST PASSED: ${files} calculator files rebuilt and matched`);
process.exitCode = bad ? 1 : 0;
