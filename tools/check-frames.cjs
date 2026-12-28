/* Frame check: plays recorded key scripts through (a) the browser build of the engine, run by the
   page's own site/js/engine.js, and (b) check builds of the same source compiled for this
   computer, then compares the screen after every key state. Both sides read the release .8xv
   files; each side has its own reader for them.
   usage: node tools/check-frames.cjs [--quick]   (run tools/build-web.sh and build-check.sh first) */
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), { execFileSync } = require("child_process");
const root = path.resolve(__dirname, "..");
const TiEngine = require(path.join(root, "site/js/engine.js"));
const TiFiles = require(path.join(root, "site/js/ti-files.js"));
const quick = process.argv.includes("--quick");
const filesDir = path.join(root, "release/alder-ridge");
const drivers = fs.readdirSync(path.join(root, "build/check")).filter(n => /^driver-/.test(n)).sort();
if (!drivers.length) throw new Error("no check drivers built");

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const st = names => TiEngine.keyState(names);
const tap = (out, k) => { out.push(st([k]), st([])); };

function masher(seed, presses) {
  const r = rng(seed), out = [st([])];
  const pool = [["enter", 50], ["1", 5], ["2", 5], ["3", 4], ["4", 3], ["5", 1], ["6", 1], ["7", 1], ["8", 1], ["9", 1], ["up", 5], ["down", 7], ["left", 3], ["right", 4], ["clear", 0.35], ["0", 1], ["2nd", 1], ["alpha", 1], ["del", 1], ["graph", 0.5], ["mode", 0.5]];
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
  for (let i = 0; i < rounds; i++) {
    tap(out, "enter");
    if (policy <= 4) tap(out, String(policy));
    else if (policy === 5) tap(out, String(1 + (i % 9)));
    else if (policy === 6) { tap(out, "down"); tap(out, "enter"); }
    else { tap(out, "up"); tap(out, "enter"); }
  }
  return out;
}

const scripts = [];
const seeds = quick ? 4 : 16;
for (let s = 1; s <= seeds; s++) scripts.push({ name: `masher-${s}`, states: masher(1000 + s, quick ? 1500 : 4000) });
for (let route = 0; route < 16; route++) for (let policy = 1; policy <= (quick ? 2 : 7); policy++) scripts.push({ name: `tour-r${route + 1}-p${policy}`, states: tour(route, policy, quick ? 200 : 300) });
/* Leaving the program: Clear on the title, and Clear twice from inside a story. */
{ const a = [st([])]; tap(a, "clear"); tap(a, "enter"); scripts.push({ name: "quit-from-title", states: a }); }
{ const a = [st([])]; tap(a, "down"); tap(a, "enter"); tap(a, "enter"); tap(a, "clear"); tap(a, "clear"); tap(a, "enter"); scripts.push({ name: "quit-from-story", states: a }); }

(async () => {
  const wasm = fs.readFileSync(path.join(root, "build/web/story-engine.wasm"));
  const module = await TiEngine.compile(wasm);
  const vars = [];
  for (const f of fs.readdirSync(filesDir).filter(f => f.endsWith(".8xv")).sort()) {
    const v = TiFiles.parseTiFile(new Uint8Array(fs.readFileSync(path.join(filesDir, f))));
    if (v.type !== TiFiles.TYPE_APPVAR || v.name + ".8xv" !== f) throw new Error("unexpected file " + f);
    vars.push(v);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "frames-"));
  const seen = new Set();
  let compared = 0, rawCompared = 0, ended = 0, repeatScans = 0;
  for (const [n, script] of scripts.entries()) {
    const bin = Buffer.alloc(script.states.length * 8);
    script.states.forEach((s, i) => bin.set(s, i * 8));
    const file = path.join(tmp, "script.bin");
    fs.writeFileSync(file, bin);
    /* browser build */
    const eng = new TiEngine(module);
    vars.forEach(v => eng.addVar(v.name, v.content));
    eng.start();
    const web = [], raw = new Map(), every = 97;
    let consumed = 1, end = null;
    const note = () => {
      if (eng.status === "waiting") {
        const h = BigInt.asUintN(64, eng.lcdHash()).toString(16).padStart(16, "0");
        web.push(`${consumed} ${h}`); seen.add(h);
        if (n % 8 === 0 && consumed % every === 0) raw.set(consumed, Buffer.from(new Uint8Array(eng.lcd.buffer, eng.lcd.byteOffset, eng.lcd.byteLength)));
      }
    };
    note();
    for (let i = 1; i < script.states.length && eng.status === "waiting"; i++) { eng.pushKeys(script.states[i]); consumed++; note(); }
    if (eng.status === "ended") { end = `END exit ${eng.exitCode} states=${consumed}`; ended++; }
    else if (eng.status === "waiting") end = `END script 0 states=${consumed}`;
    else throw new Error(`${script.name}: browser build status ${eng.status}`);
    if (eng.status === "waiting" && eng.openHandles() > 1) throw new Error(`${script.name}: ${eng.openHandles()} files left open`);
    /* check builds */
    for (const driver of drivers) {
      for (const repeat of [false, true]) {
        const dumpDir = path.join(tmp, "dump");
        const args = [filesDir, file];
        if (repeat) args.push("--repeat", String(77 + n));
        const doDump = !repeat && raw.size && driver === drivers[0];
        if (doDump) { fs.mkdirSync(dumpDir, { recursive: true }); args.push("--dump", dumpDir, String(every)); }
        const text = execFileSync(path.join(root, "build/check", driver), args, { encoding: "utf8", maxBuffer: 1 << 28 }).trim().split("\n");
        const last = text.pop();
        const m = /^END (\w+) (-?\d+) states=(\d+) scans=(\d+) repeat_scans=(\d+)$/.exec(last);
        if (!m) throw new Error(`${script.name} ${driver}: ${last}`);
        if (`END ${m[1]} ${m[2]} states=${m[3]}` !== end) throw new Error(`${script.name} ${driver}: ended "${last}", browser build "${end}"`);
        if (text.length !== web.length) throw new Error(`${script.name} ${driver}: ${text.length} screens, browser build ${web.length}`);
        for (let i = 0; i < web.length; i++) if (text[i] !== web[i]) throw new Error(`${script.name} ${driver}${repeat ? " repeat" : ""}: screen differs at state ${web[i].split(" ")[0]}: ${text[i]} vs ${web[i]}`);
        compared += web.length; repeatScans += Number(m[5]);
        if (doDump) for (const [index, bytes] of raw) {
          const theirs = fs.readFileSync(path.join(dumpDir, String(index).padStart(8, "0") + ".raw"));
          if (!theirs.equals(bytes)) throw new Error(`${script.name}: raw screen differs at state ${index}`);
          rawCompared++;
        }
      }
    }
  }
  const totalStates = scripts.reduce((s, x) => s + x.states.length, 0);
  const result = { scripts: scripts.length, key_states: totalStates, check_builds: drivers, screens_compared: compared, raw_screens_compared: rawCompared, distinct_screens: seen.size, runs_that_quit_the_program: ended, repeat_scans_with_no_redraw: repeatScans, wasm_sha256: TiFiles.sha256(new Uint8Array(wasm)), result: "PASS" };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(root, "build/frame-check.json"), JSON.stringify(result, null, 2) + "\n");
})().catch(err => { console.error("FAIL", err.message); process.exit(1); });
