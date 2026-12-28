/* Checks the cartridge player (the STORY program's browser build, build/web/story-player.wasm).
   A. Playing Alder Ridge, it must show what the original Alder Ridge program's build shows, key
      state by key state. The only difference allowed is the one-line credit the player adds at
      the very top of the title screen (rows 0 to 9).
   B. It must match check builds of the same source compiled for this computer (run
      tools/build-check.sh "<compiler>" cart-<name> cart), on calculators holding no game, one
      game and two games, so the cartridge list and short title screens are covered too.
   usage: node tools/check-player.cjs [--quick] */
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), { execFileSync } = require("child_process");
const root = path.resolve(__dirname, "..");
const TiEngine = require(path.join(root, "site/js/engine.js"));
const TiFiles = require(path.join(root, "site/js/ti-files.js"));
const { buildGame } = require(path.join(root, "kit/tools/make-cartridge.cjs"));
const quick = process.argv.includes("--quick");
const drivers = fs.readdirSync(path.join(root, "build/check")).filter(n => /^cart-/.test(n) && !n.includes("obj")).sort();
if (!drivers.length) throw new Error("no cart check builds");

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const st = names => TiEngine.keyState(names);
const tap = (out, k) => { out.push(st([k]), st([])); };
function masher(seed, presses, clearWeight) {
  const r = rng(seed), out = [st([])];
  const pool = [["enter", 50], ["1", 5], ["2", 5], ["3", 4], ["4", 3], ["5", 1], ["6", 1], ["7", 1], ["8", 1], ["9", 1], ["up", 5], ["down", 7], ["left", 3], ["right", 4], ["clear", clearWeight], ["0", 1], ["2nd", 1], ["alpha", 1], ["del", 1]];
  const total = pool.reduce((n, p) => n + p[1], 0);
  const pick = () => { let x = r() * total; for (const p of pool) { if ((x -= p[1]) < 0) return p[0]; } return "enter"; };
  for (let i = 0; i < presses; i++) {
    const a = pick();
    if (r() < 0.08) { const b = pick(); if (a === b) { tap(out, a); continue; } out.push(st([a]), st([a, b]), r() < 0.5 ? st([b]) : st([a]), st([])); }
    else tap(out, a);
  }
  return out;
}
function tour(route, policy, rounds) {
  const out = [st([])];
  for (let i = 0; i < route % 4; i++) tap(out, "right");
  for (let i = 0; i < (route >> 2); i++) tap(out, "down");
  tap(out, "enter");
  for (let i = 0; i < rounds; i++) { tap(out, "enter"); if (policy <= 4) tap(out, String(policy)); else { tap(out, "down"); tap(out, "enter"); } }
  return out;
}
const bytesOf = eng => Buffer.from(new Uint8Array(eng.lcd.buffer, eng.lcd.byteOffset, eng.lcd.byteLength));
const hashOf = eng => BigInt.asUintN(64, eng.lcdHash()).toString(16).padStart(16, "0");

(async () => {
  const alderModule = await TiEngine.compile(fs.readFileSync(path.join(root, "build/web/story-engine.wasm")));
  const playerWasm = fs.readFileSync(path.join(root, "build/web/story-player.wasm"));
  const playerModule = await TiEngine.compile(playerWasm);
  const games = {};
  for (const id of ["alder-ridge", "starter"]) {
    const built = buildGame(path.join(root, "games", id));
    if (!built.ok) throw new Error(`${id}: ${built.errors.join("; ")}`);
    games[id] = built.files.filter(f => f.file.endsWith(".8xv")).map(f => ({ file: f.file, data: f.data, v: TiFiles.parseTiFile(new Uint8Array(f.data)) }));
  }
  /* A: the original release files, read from release/, against the kit's rebuild plus the index.
     The two may differ only in the source stamp (tools/build-kit.cjs checks where). */
  const releaseDir = path.join(root, "release/alder-ridge");
  const releaseVars = fs.readdirSync(releaseDir).filter(f => f.endsWith(".8xv")).sort().map(f => TiFiles.parseTiFile(new Uint8Array(fs.readFileSync(path.join(releaseDir, f)))));
  for (const v of releaseVars) { const mine = games["alder-ridge"].find(g => g.v.name === v.name); if (!mine || mine.v.content.length !== v.content.length) throw new Error(`kit build of ${v.name} is not the size of the release file`); }
  const scriptsA = [];
  for (let s = 1; s <= (quick ? 3 : 8); s++) scriptsA.push({ name: `masher-${s}`, states: masher(2000 + s, quick ? 1500 : 4000, 0.35) });
  for (let route = 0; route < 16; route++) for (const policy of quick ? [1] : [1, 2, 3, 5]) scriptsA.push({ name: `tour-r${route + 1}-p${policy}`, states: tour(route, policy, quick ? 150 : 300) });
  { const a = [st([])]; tap(a, "clear"); tap(a, "enter"); scriptsA.push({ name: "quit-from-title", states: a }); }
  let statesA = 0, identical = 0, titleOnly = 0, endedA = 0;
  const TOP = 10 * 320 * 2;
  for (const script of scriptsA) {
    const a = new TiEngine(alderModule), p = new TiEngine(playerModule);
    releaseVars.forEach(v => a.addVar(v.name, v.content));
    games["alder-ridge"].forEach(g => p.addVar(g.v.name, g.v.content));
    a.start(); p.start();
    for (let i = 1; ; i++) {
      if (a.status !== p.status) throw new Error(`A ${script.name}: state ${i}: Alder Ridge program is ${a.status}, player is ${p.status}`);
      if (a.status !== "waiting") { endedA++; if (a.exitCode !== p.exitCode) throw new Error(`A ${script.name}: exit codes differ`); break; }
      const x = bytesOf(a), y = bytesOf(p);
      if (x.equals(y)) identical++;
      else if (x.subarray(TOP).equals(y.subarray(TOP))) titleOnly++;
      else throw new Error(`A ${script.name}: screens differ below the credit line at state ${i}`);
      statesA++;
      if (i >= script.states.length) break;
      a.pushKeys(script.states[i]); p.pushKeys(script.states[i]);
    }
  }
  /* B: player browser build against check builds, on four calculators. */
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "player-"));
  const shelves = { none: [], starter: games.starter, alder: games["alder-ridge"], both: [...games["alder-ridge"], ...games.starter] };
  let comparedB = 0, statesB = 0, endedB = 0, repeatScans = 0; const seen = new Set();
  for (const [shelf, files] of Object.entries(shelves)) {
    const dir = path.join(tmp, shelf); fs.mkdirSync(dir);
    for (const f of files) fs.writeFileSync(path.join(dir, f.file), f.data);
    const scripts = [];
    for (let s = 1; s <= (quick ? 2 : 6); s++) scripts.push({ name: `masher-${s}`, states: masher(3000 + s, quick ? 1200 : 3000, shelf === "both" ? 1.5 : 0.4) });
    { const a = [st([])]; for (const k of ["down", "enter", "enter", "1", "enter", "clear", "clear", "up", "enter", "right", "down", "left", "up", "enter", "enter", "clear", "clear", "clear", "enter"]) tap(a, k); scripts.push({ name: "walk", states: a }); }
    for (const [n, script] of scripts.entries()) {
      const bin = Buffer.alloc(script.states.length * 8); script.states.forEach((s, i) => bin.set(s, i * 8));
      const file = path.join(tmp, "script.bin"); fs.writeFileSync(file, bin);
      const eng = new TiEngine(playerModule); files.forEach(f => eng.addVar(f.v.name, f.v.content)); eng.start();
      const web = []; let consumed = 1, end;
      const note = () => { if (eng.status === "waiting") { const h = hashOf(eng); web.push(`${consumed} ${h}`); seen.add(h); } };
      note();
      for (let i = 1; i < script.states.length && eng.status === "waiting"; i++) { eng.pushKeys(script.states[i]); consumed++; note(); }
      if (eng.status === "ended") { end = `END exit ${eng.exitCode} states=${consumed}`; endedB++; } else if (eng.status === "waiting") end = `END script 0 states=${consumed}`; else throw new Error(`B ${shelf} ${script.name}: status ${eng.status}`);
      if (eng.status === "waiting" && eng.openHandles() > 1) throw new Error(`B ${shelf} ${script.name}: ${eng.openHandles()} files left open`);
      statesB += consumed;
      for (const driver of drivers) for (const repeat of [false, true]) {
        const args = [dir, file]; if (repeat) args.push("--repeat", String(55 + n));
        const text = execFileSync(path.join(root, "build/check", driver), args, { encoding: "utf8", maxBuffer: 1 << 28 }).trim().split("\n");
        const last = text.pop(), m = /^END (\w+) (-?\d+) states=(\d+) scans=(\d+) repeat_scans=(\d+)$/.exec(last);
        if (!m) throw new Error(`B ${shelf} ${script.name} ${driver}: ${last}`);
        if (`END ${m[1]} ${m[2]} states=${m[3]}` !== end) throw new Error(`B ${shelf} ${script.name} ${driver}: ended "${last}", browser build "${end}"`);
        if (text.length !== web.length) throw new Error(`B ${shelf} ${script.name} ${driver}: ${text.length} screens, browser build ${web.length}`);
        for (let i = 0; i < web.length; i++) if (text[i] !== web[i]) throw new Error(`B ${shelf} ${script.name} ${driver}${repeat ? " repeat" : ""}: screen differs at state ${web[i].split(" ")[0]}`);
        comparedB += web.length; repeatScans += Number(m[5]);
      }
    }
  }
  const result = {
    player_wasm_sha256: TiFiles.sha256(new Uint8Array(playerWasm)),
    against_alder_ridge_program: { scripts: scriptsA.length, key_states: statesA, screens_identical: identical, screens_differing_only_in_the_credit_line: titleOnly, runs_that_quit: endedA },
    against_check_builds: { builds: drivers, calculators: Object.keys(shelves), key_states: statesB, screens_compared: comparedB, distinct_screens: seen.size, runs_that_quit: endedB, repeat_scans_with_no_redraw: repeatScans },
    result: "PASS",
  };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(root, "build/player-check.json"), JSON.stringify(result, null, 2) + "\n");
})().catch(err => { console.error("FAIL", err.message); process.exit(1); });
