/* Builds the page's cartridges from the cartridge descriptions in cartridges/*.json.
   A cartridge is what a game is on the calculator, a program file and its data files, plus the
   browser build of that same program. For each one this writes:
     site/cartridges/<id>/files.json    one array, one record per line: the calculator files and
                                        three text files, in the order they go into the download zip
     site/cartridges/<id>/program.json  the WebAssembly build of the program, as base64
     site/cartridges/player.json        the browser build of the cartridge player (STORY), for
                                        games loaded from a file
   and one shelf list for them all:
     site/cartridges/index.json         one record per cartridge: its words, the recorded
                                        fingerprints, and a label picture taken from the program's
                                        own screen
   Same inputs give the same outputs. Stops if a calculator file does not match its recorded fingerprint. */
"use strict";
const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "..");
const TiFiles = require(path.join(root, "site/js/ti-files.js"));
const TiEngine = require(path.join(root, "site/js/engine.js"));
const b64 = bytes => Buffer.from(bytes).toString("base64");

(async () => {
  const shelf = [], report = [];
  for (const file of fs.readdirSync(path.join(root, "cartridges")).filter(f => f.endsWith(".json")).sort()) {
    const c = JSON.parse(fs.readFileSync(path.join(root, "cartridges", file), "utf8"));
    const dir = path.join(root, c.release);
    const names = fs.readdirSync(dir).filter(n => /\.(8xp|8xv)$/.test(n)).sort((a, b) => (a.endsWith(".8xp") ? 0 : 1) - (b.endsWith(".8xp") ? 0 : 1) || (a < b ? -1 : 1));
    if (names.length !== Object.keys(c.recorded).length) throw new Error(`${c.id}: ${names.length} files, ${Object.keys(c.recorded).length} recorded`);
    const records = names.map(name => {
      const bytes = new Uint8Array(fs.readFileSync(path.join(dir, name)));
      const v = TiFiles.parseTiFile(bytes), sum = TiFiles.sha256(bytes);
      if (c.recorded[name] !== sum) throw new Error(`${c.id}: ${name} does not match its recorded fingerprint`);
      return { name, kind: name.endsWith(".8xp") ? "program" : "data", variable: v.name, bytes: bytes.length, sha256: sum, b64: b64(bytes) };
    });
    if (records.filter(r => r.kind === "program").length !== 1 || records[0].variable !== c.program) throw new Error(`${c.id}: expected one program named ${c.program}`);
    const sums = records.map(r => `${r.sha256}  ${r.name}`).join("\n") + "\n";
    const text = (name, body) => { const bytes = new Uint8Array(Buffer.from(body, "utf8")); return { name, kind: "text", bytes: bytes.length, sha256: TiFiles.sha256(bytes), b64: b64(bytes) }; };
    const all = [text("README.txt", fs.readFileSync(path.join(root, c.readme), "utf8")), ...records, text("SHA256SUMS.txt", sums), text("THIRD-PARTY-NOTICES.txt", fs.readFileSync(path.join(root, "THIRD-PARTY-NOTICES.txt"), "utf8"))];
    fs.writeFileSync(path.join(dir, "SHA256SUMS.txt"), sums);
    const out = path.join(root, "site/cartridges", c.id);
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, "files.json"), "[\n" + all.map(r => JSON.stringify(r)).join(",\n") + "\n]\n");
    const wasm = new Uint8Array(fs.readFileSync(path.join(root, c.browser_program)));
    fs.writeFileSync(path.join(out, "program.json"), JSON.stringify({ program: c.program, bytes: wasm.length, sha256: TiFiles.sha256(wasm), b64: b64(wasm) }) + "\n");
    /* The label is a piece of the program's own screen: start it, press the listed keys, cut the crop. */
    const eng = new TiEngine(await TiEngine.compile(wasm));
    records.filter(r => r.kind === "data").forEach(r => { const v = TiFiles.parseTiFile(TiFiles.fromBase64(r.b64)); eng.addVar(v.name, v.content); });
    eng.start();
    for (const key of c.label.press) { eng.pushKeys(TiEngine.keyState([key])); eng.pushKeys(TiEngine.keyState([])); }
    const [x0, y0, w, h] = c.label.crop, label = new Uint8Array(w * h * 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = eng.lcd[(y0 + y) * 320 + x0 + x]; label[(y * w + x) * 2] = v & 255; label[(y * w + x) * 2 + 1] = v >> 8; }
    const zip = TiFiles.makeZip(all.map(r => ({ name: r.name, bytes: TiFiles.fromBase64(r.b64) })));
    fs.mkdirSync(path.join(root, "build"), { recursive: true });
    fs.writeFileSync(path.join(root, "build", c.zip), zip);
    const total = records.reduce((n, r) => n + r.bytes, 0);
    shelf.push({ id: c.id, order: c.order, start: c.start, title: c.title, by: c.by, kind: c.kind, program: c.program, blurb: c.blurb, proof: c.proof, zip: c.zip,
      calculator_files: records.length, calculator_bytes: total, keys: c.keys, key_help: c.key_help,
      program_sha256: TiFiles.sha256(wasm), recorded: c.recorded, label: { width: w, height: h, rgb565_b64: b64(label) } });
    report.push({ id: c.id, calculator_files: records.length, calculator_bytes: total, zip: c.zip, zip_bytes: zip.length, zip_sha256: TiFiles.sha256(zip), wasm_bytes: wasm.length, wasm_sha256: TiFiles.sha256(wasm) });
  }
  shelf.sort((a, b) => a.order - b.order);
  fs.writeFileSync(path.join(root, "site/cartridges/index.json"), "[\n" + shelf.map(r => JSON.stringify(r)).join(",\n") + "\n]\n");
  /* The cartridge player on its own, for games a person loads from a file made with the maker kit. */
  const player = new Uint8Array(fs.readFileSync(path.join(root, "build/web/story-player.wasm")));
  fs.writeFileSync(path.join(root, "site/cartridges/player.json"), JSON.stringify({ program: "STORY", bytes: player.length, sha256: TiFiles.sha256(player), b64: b64(player) }) + "\n");
  console.log(JSON.stringify(report, null, 2));
})().catch(err => { console.error("FAIL", err.message); process.exit(1); });
