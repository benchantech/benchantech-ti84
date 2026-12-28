/* Worst-path C stack bound for a linked CEdev program, read from its obj/lto.s.
   The calculator's C stack is about 4 KB, right above the operating system's memory. Running past
   it corrupts that memory and forces a RAM clear, so the build stops if the worst call path
   needs more than the budget (3,072 bytes unless TI_STACK_BUDGET says otherwise).
   Frame sizes come from `ld hl, -N / call __frameset`; every call adds 3 bytes of return address
   and every framed function 3 bytes of saved IX. Library calls are covered by the reserve
   between the budget and the real stack.
   usage: node tools/check-stack.cjs targets/ce/obj/lto.s */
"use strict";
const fs = require("fs"), path = require("path");
const BUDGET = Number(process.env.TI_STACK_BUDGET || 3072);
const file = path.resolve(process.argv[2] || "targets/ce/obj/lto.s");
const frames = new Map(), calls = new Map();
let fn = null, lastLd = null;
for (const raw of fs.readFileSync(file, "utf8").split("\n")) {
  const line = raw.trim();
  const label = /^(_[A-Za-z0-9_]+):/.exec(raw);
  if (label) { fn = label[1]; frames.set(fn, frames.get(fn) || 0); calls.set(fn, calls.get(fn) || new Set()); continue; }
  if (!fn) continue;
  const ld = /^ld\s+hl,\s*(-\d+)$/.exec(line);
  if (ld) { lastLd = -Number(ld[1]); continue; }
  const call = /^(?:call|jp)\s+(?:[a-z]+,\s*)?(_[A-Za-z0-9_]+)$/.exec(line);
  if (call) {
    if (call[1] === "__frameset" && lastLd != null) frames.set(fn, lastLd + 3);
    else if (call[1] === "__frameset0") frames.set(fn, Math.max(frames.get(fn), 3));
    else calls.get(fn).add(call[1]);
  }
  lastLd = null;
}
const memo = new Map(), active = new Set();
function depth(name) {
  if (!frames.has(name)) return { bytes: 0, path: [name] };
  if (memo.has(name)) return memo.get(name);
  if (active.has(name)) throw new Error(`recursive call through ${name}; stack is unbounded`);
  active.add(name);
  let best = { bytes: 0, path: [] };
  for (const callee of calls.get(name)) { const d = depth(callee); if (d.bytes + 3 > best.bytes) best = { bytes: d.bytes + 3, path: d.path }; }
  active.delete(name);
  const result = { bytes: frames.get(name) + best.bytes, path: [name, ...best.path] };
  memo.set(name, result);
  return result;
}
if (!frames.has("_main")) throw new Error(`no _main in ${file}`);
const worst = depth("_main");
console.log(`stack worst path ${worst.bytes}/${BUDGET} bytes: ${worst.path.join(" -> ")}`);
console.log(`largest frames: ${[...frames].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, b]) => `${n}=${b}`).join(" ")}`);
if (worst.bytes > BUDGET) { console.error(`stack FAIL: ${worst.bytes} bytes exceeds the ${BUDGET}-byte budget`); process.exit(1); }
