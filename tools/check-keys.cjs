/* Key table check: every key bit in the browser target's keypadc.h and in the page's engine.js
   must equal the value in CEdev's own keypadc.h.
   usage: node tools/check-keys.cjs /path/to/CEdev */
"use strict";
const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, ".."), cedev = process.argv[2];
if (!cedev) { console.error("usage: node tools/check-keys.cjs /path/to/CEdev"); process.exit(2); }
const defines = text => {
  const out = new Map(); let group = 0;
  for (const line of text.split("\n")) {
    const g = /\/\*\s*(?:Keyboard )?group (\d)\b/i.exec(line); if (g) group = Number(g[1]);
    const d = /^#define\s+(kb_\w+)\s+\(1<<(\d)\)/.exec(line); if (d && group) out.set(d[1], [group, Number(d[2])]);
  }
  return out;
};
const theirs = defines(fs.readFileSync(path.join(cedev, "include/keypadc.h"), "utf8"));
const ours = defines(fs.readFileSync(path.join(root, "targets/web/include/keypadc.h"), "utf8"));
const page = require(path.join(root, "site/js/engine.js")).KEYS;
const jsName = n => ({ kb_Yequ: "yequ", kb_GraphVar: "graphvar", kb_DecPnt: "decpnt", kb_LParen: "lparen", kb_RParen: "rparen" }[n] || n.slice(3).toLowerCase());
let bad = 0;
if (ours.size !== 49) { console.error(`expected 49 keys in the browser header, found ${ours.size}`); bad++; }
for (const [name, at] of ours) {
  const real = theirs.get(name), js = page[jsName(name)];
  if (!real || real[0] !== at[0] || real[1] !== at[1]) { console.error(`${name}: header says group ${at[0]} bit ${at[1]}, CEdev says ${real}`); bad++; }
  if (!js || js[0] !== at[0] || js[1] !== at[1]) { console.error(`${name}: page says ${js}, header says ${at}`); bad++; }
}
if (Object.keys(page).length !== ours.size) { console.error("page key table has a different number of keys"); bad++; }
console.log(bad ? "FAIL" : `key table PASS: ${ours.size} keys equal CEdev's keypadc.h in the header and in the page`);
process.exit(bad ? 1 : 0);
