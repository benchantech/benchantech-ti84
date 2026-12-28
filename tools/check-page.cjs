/* Page logic check, without a browser: loads site/index.html in jsdom, lets the page's own scripts
   show the cartridge screen, loads the cartridge with the on-screen keys, plays, and compares every
   screen the page paints with the program run directly. Also covers quitting back to the
   cartridge screen, the Cartridges button, zoom, the zip the page hands to the save prompt, the
   bar of five screens, the games list, loading a kit-made game from a file (stored and
   compressed zips), the prompt that Create and Export build, and the kit download.
   It cannot see layout: how the page looks still needs a real screen.
   usage: NODE_PATH=<folder with jsdom> node tools/check-page.cjs */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, ".."), site = path.join(root, "site");
const TiEngine = require(path.join(site, "js/engine.js")), TiFiles = require(path.join(site, "js/ti-files.js"));
const md5 = b => crypto.createHash("md5").update(b).digest("hex");

const painted = [], labels = [], fetched = []; let saved = null, snapshot = null, copied = null;
/* The page's markup without its outside stylesheet; its scripts are run below, in page order. */
const html = fs.readFileSync(path.join(site, "index.html"), "utf8");
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
if (scripts.join(" ") !== "js/ti-files.js js/engine.js js/app.js") throw new Error("unexpected scripts: " + scripts);
const dom = new JSDOM(html.replace(/<script src="[^"]+"><\/script>/g, "").replace(/<link rel="stylesheet"[^>]*>/, ""), {
  url: "https://page.invalid/index.html", runScripts: "outside-only", pretendToBeVisual: true,
  beforeParse(window) {
    window.WebAssembly = WebAssembly;
    /* jsdom has no stream decompression; Node's own is what a browser's does. */
    window.DecompressionStream = DecompressionStream; window.Response = Response; window.Blob = Blob;
    Object.defineProperty(window.navigator, "clipboard", { value: { writeText: text => { copied = text; return Promise.resolve(); } }, configurable: true });
    window.fetch = url => { fetched.push(url); return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(fs.readFileSync(path.join(site, url), "utf8"))) }); };
    window.HTMLCanvasElement.prototype.getContext = function () {
      const el = this;
      return {
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: img => (el.id === "lcd" ? painted : labels).push(md5(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength)))
      };
    };
    window.claude = {
      use: name => Promise.resolve(name === "downloads" ? { save: req => { saved = req; return Promise.resolve({ status: "saved" }); } } : null),
      hot: { snapshot: fn => { snapshot = fn; } }
    };
  }
});
const { window } = dom, { document } = window;
for (const src of scripts) window.eval(fs.readFileSync(path.join(site, src), "utf8"));
const wait = ms => new Promise(r => setTimeout(r, ms));
const fail = msg => { console.error("FAIL", msg); process.exit(1); };
const $ = id => document.getElementById(id);
const until = async (what, test) => { for (let i = 0; i < 200; i++) { if (test()) return; await wait(25); } fail("timed out waiting for " + what + ": " + $("lcd-note-text").textContent); };

(async () => {
  const shelfEl = $("shelf"), noteBox = $("lcd-note");
  const litKeys = () => [...document.querySelectorAll("#keys .lit")].map(k => k.getAttribute("data-key")).sort().join(" ");
  const key = name => document.querySelector(`#keys [data-key="${name}"]`);
  const pointer = (el, type, id) => { const e = new window.MouseEvent(type, { bubbles: true, cancelable: true }); Object.defineProperty(e, "pointerId", { value: id }); el.dispatchEvent(e); };
  const kb = (type, k) => document.dispatchEvent(new window.KeyboardEvent(type, { key: k, bubbles: true, cancelable: true }));
  const black = md5(Buffer.from(new Uint8Array(320 * 240 * 4).map((v, i) => (i % 4 === 3 ? 255 : 0))));

  /* ---- a first visit opens on the welcome: one main button, no bar, no strip ---- */
  const welcome = $("screen-welcome");
  if (welcome.hidden || document.body.getAttribute("data-tab") !== "welcome" || !$("screen-play").hidden || !$("tour").hidden) fail("a first visit should open on the welcome alone");
  if (welcome.querySelectorAll("button").length !== 2 || $("welcome-try").textContent !== "Play a game") fail("the welcome should offer one main button and a way to skip");
  if (!html.includes('body[data-tab="welcome"] .bar,body[data-tab="welcome"] .tabs,body[data-tab="welcome"] .tour{display:none}')) fail("the bar and strip are not hidden on the welcome");
  if (snapshot().welcome !== true || snapshot().seen !== false) fail("the welcome is not in the saved state");
  $("welcome-skip").click();
  if (!welcome.hidden || $("screen-play").hidden || document.body.getAttribute("data-tab") !== "play" || !$("tour").hidden || snapshot().seen !== true) fail("Skip should go to Play with no strip");

  /* ---- the cartridge screen comes up first, before any game file is fetched ---- */
  await until("the cartridge screen", () => !shelfEl.hidden && noteBox.hidden);
  const carts = document.querySelectorAll("#shelf-list .cart");
  if (carts.length !== 2 || !carts[0].classList.contains("sel") || !/Alder Ridge/.test(carts[0].textContent) || !/The Lost Sock/.test(carts[1].textContent)) fail("cartridge screen should list Alder Ridge, selected, then The Lost Sock");
  if (document.querySelector("#shelf-list .cart-empty")) fail("with two games the list should have no empty slot");
  if (fetched.join(" ") !== "cartridges/index.json") fail("fetched before a cartridge was picked: " + fetched);
  if (labels.length < 2) fail("the cartridge labels were not drawn");
  if (litKeys() !== "down enter up") fail("keys lit on the cartridge screen: " + litKeys());
  if (!$("eject").disabled || !$("restart").disabled || !$("download").disabled) fail("buttons should be off with no cartridge");
  if (document.querySelectorAll("#keys [data-key]").length !== 49) fail("expected 49 keys");
  if (painted[painted.length - 1] !== black) fail("screen should be blank behind the cartridge screen");

  /* reference: the program run directly, same files */
  const ref = new TiEngine(await TiEngine.compile(fs.readFileSync(path.join(root, "build/web/story-engine.wasm"))));
  for (const f of fs.readdirSync(path.join(root, "release/alder-ridge")).filter(f => f.endsWith(".8xv")).sort()) { const v = TiFiles.parseTiFile(new Uint8Array(fs.readFileSync(path.join(root, "release/alder-ridge", f)))); ref.addVar(v.name, v.content); }
  const refHash = () => md5(Buffer.from(TiEngine.lcdToRgba(ref.lcd, new Uint8Array(320 * 240 * 4))));
  const same = what => { const last = painted[painted.length - 1], want = refHash(); if (last !== want) fail(`${what}: page shows ${last}, program ${want}`); };
  /* the label is the piece of the program's own first story page that the cartridge description names */
  ref.start(); ref.pushKeys(TiEngine.keyState(["enter"])); ref.pushKeys(TiEngine.keyState([]));
  const crop = new Uint16Array(160 * 80);
  for (let y = 0; y < 80; y++) for (let x = 0; x < 160; x++) crop[y * 160 + x] = ref.lcd[y * 320 + 80 + x];
  if (labels[0] !== md5(Buffer.from(TiEngine.lcdToRgba(crop, new Uint8Array(160 * 80 * 4))))) fail("label differs from the program's screen");

  /* ---- arrows move the frame, Enter loads ---- */
  pointer(key("down"), "pointerdown", 1); pointer(key("down"), "pointerup", 1);
  if (!document.querySelectorAll("#shelf-list .cart")[1].classList.contains("sel")) fail("Down did not move to the second cartridge");
  pointer(key("up"), "pointerdown", 1); pointer(key("up"), "pointerup", 1);
  if (!document.querySelector("#shelf-list .cart").classList.contains("sel")) fail("selection lost");
  pointer(key("enter"), "pointerdown", 1); pointer(key("enter"), "pointerup", 1);
  await until("Alder Ridge to load", () => shelfEl.hidden && noteBox.hidden && !$("restart").disabled);
  if (fetched.slice(1).sort().join(" ") !== "cartridges/alder-ridge/files.json cartridges/alder-ridge/program.json") fail("fetched: " + fetched);
  ref.start(); same("title after load");
  if (litKeys() !== "1 2 3 4 5 6 7 8 9 clear down enter left right up") fail("keys lit in the game: " + litKeys());
  if ($("eject").disabled) fail("Cartridges button should be on");

  const tap = name => {
    const el = key(name); if (!el) fail("no key " + name);
    pointer(el, "pointerdown", 1); ref.pushKeys(TiEngine.keyState([name])); same(name + " down");
    if (!el.classList.contains("is-down")) fail(name + " did not show as pressed");
    pointer(el, "pointerup", 1); ref.pushKeys(TiEngine.keyState([])); same(name + " up");
  };
  let taps = 0;
  for (const name of ["right", "down", "left", "up", "down", "enter"]) { tap(name); taps++; }
  for (let i = 0; i < 400; i++) { tap(i % 7 === 3 ? "2" : i % 11 === 5 ? "down" : i % 13 === 6 ? "sin" : "enter"); taps++; }
  /* each arrow keeps the class that places it in the cross, pressed or not, and the stylesheet places that class */
  const css = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));
  for (const [dir, col, row] of [["up", 2, 1], ["left", 1, 2], ["right", 3, 2], ["down", 2, 3]]) {
    const el = key(dir);
    if (!el.parentNode.classList.contains("dpad") || !el.classList.contains("dir-" + dir)) fail("arrow " + dir + " lost its place class");
    if (!css.includes(`.dpad .dir-${dir}{grid-column:${col};grid-row:${row}}`)) fail("no grid place for arrow " + dir);
  }
  for (const k of document.querySelectorAll("#keys [data-key]")) if (k.classList.contains("is-down")) fail("key " + k.getAttribute("data-key") + " shows as pressed at rest");
  /* two fingers: hold enter, add 1, lift enter, lift 1 */
  pointer(key("enter"), "pointerdown", 1); ref.pushKeys(TiEngine.keyState(["enter"])); same("enter held");
  pointer(key("1"), "pointerdown", 2); ref.pushKeys(TiEngine.keyState(["enter", "1"])); same("enter+1");
  pointer(key("enter"), "pointerup", 1); ref.pushKeys(TiEngine.keyState(["1"])); same("1 held");
  pointer(key("1"), "pointerup", 2); ref.pushKeys(TiEngine.keyState([])); same("all up");
  /* computer keyboard */
  for (const [k, name] of [["Enter", "enter"], ["3", "3"], ["ArrowDown", "down"], ["Enter", "enter"]]) {
    kb("keydown", k); ref.pushKeys(TiEngine.keyState([name])); same("keyboard " + k + " down");
    kb("keyup", k); ref.pushKeys(TiEngine.keyState([])); same("keyboard " + k + " up");
  }
  /* what a page update would restore: the cartridge and every key state since launch */
  const state = snapshot && snapshot();
  if (!state || state.cart !== "alder-ridge" || state.launch !== "0000000000000000" || state.keys.length % 16 || state.keys.length / 16 !== ref.scans / 2 - 1) fail("saved state does not match what was pressed");

  /* ---- quitting the program returns to the cartridge screen; Enter runs it again ---- */
  kb("keydown", "Escape"); ref.pushKeys(TiEngine.keyState(["clear"])); kb("keyup", "Escape"); ref.pushKeys(TiEngine.keyState([]));
  if (ref.status === "waiting") { kb("keydown", "Escape"); ref.pushKeys(TiEngine.keyState(["clear"])); kb("keyup", "Escape"); }
  if (ref.status !== "ended") fail("reference did not quit");
  if (shelfEl.hidden || !/ALDER ended/.test($("shelf-foot").textContent) || litKeys() !== "down enter up") fail("quitting should return to the cartridge screen");
  if (snapshot().cart !== null) fail("no cartridge should be saved as loaded after quitting");
  /* Enter held while the program launches: the program must not take it as a fresh press */
  kb("keydown", "Enter");
  await until("the program to run again", () => shelfEl.hidden);
  ref.start(TiEngine.keyState(["enter"])); same("run again, Enter still held");
  kb("keyup", "Enter"); ref.pushKeys(TiEngine.keyState([])); same("Enter released on the title");
  tap("enter"); tap("enter");

  /* ---- the Cartridges button ejects; tapping the cartridge loads it again ---- */
  $("eject").click();
  if (shelfEl.hidden || painted[painted.length - 1] !== black || !$("restart").disabled) fail("Cartridges button should bring the cartridge screen back");
  document.querySelector("#shelf-list .cart").click();
  await until("the cartridge to load on tap", () => shelfEl.hidden);
  ref.start(); same("loaded by tap");
  if (fetched.length !== 3) fail("the cartridge was fetched again: " + fetched);
  tap("enter");
  $("restart").click(); ref.start(); same("restart");

  /* zoom */
  const calc = $("calc"), zoom = $("lcd-zoom");
  zoom.click(); if (!calc.classList.contains("fill") || zoom.getAttribute("aria-pressed") !== "true") fail("zoom did not switch on");
  zoom.click(); if (calc.classList.contains("fill")) fail("zoom did not switch off");
  /* fewer keys / all keys: a class on the calculator, every key still there and still working */
  const mode = $("keys-mode"), wasCompact = calc.classList.contains("compact");
  if (wasCompact) fail("a wide window should start with the full keypad");
  mode.click(); if (!calc.classList.contains("compact") || snapshot().keysMode !== "few" || mode.textContent !== "Show all 49 keys") fail("fewer keys did not switch on");
  if (document.querySelectorAll("#keys [data-key]").length !== 49) fail("keys went missing in the small layout");
  tap("enter"); tap("1");
  for (const k of ["7", "8", "9", "4", "5", "6", "1", "2", "3", "clear", "enter"]) if (!css.includes(`.calc.compact [data-key="${k}"]{grid-area:`)) fail("no place for key " + k + " in the small layout");
  /* the small pad shows its fifteen keys whether or not they are in use, so it has no holes on the cartridge screen */
  const shownRule = css.split("\n").find(line => line.endsWith("{display:flex}") && line.startsWith(".calc.compact .dpad .key,")) || "";
  for (const k of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "enter"]) if (!shownRule.includes(`.calc.compact [data-key="${k}"]`)) fail("key " + k + " is not always shown in the small layout");
  if (css.includes(".calc.compact .key.dim") || !css.includes(".calc.compact .key{display:none}")) fail("the small layout must not hide keys just because they are not in use");
  mode.click(); if (calc.classList.contains("compact") || mode.textContent !== "Show only the keys in use") fail("all keys did not come back");
  /* files and download */
  const summary = $("files-summary").textContent;
  if (!/^20 of 20 files match/.test(summary) || document.querySelectorAll("#file-rows tr").length !== 20 || document.querySelectorAll("#file-rows .bad").length) fail("file check: " + summary);
  if (!/^Alder Ridge/.test($("files-title").textContent)) fail("files section title: " + $("files-title").textContent);
  const button = $("download");
  if (button.hidden || button.disabled) fail("download button not offered");
  button.click(); await wait(50);
  if (!saved || saved.filename !== "alder-ridge-ti84ce.zip") fail("nothing handed to the save prompt");
  const zip = Buffer.from(await saved.data.arrayBuffer()), built = fs.readFileSync(path.join(root, "build/alder-ridge-ti84ce.zip"));
  if (!zip.equals(built)) fail("the page's zip differs from the build's zip");
  if (!/^Saved/.test($("download-status").textContent)) fail("no saved message");
  /* ---- the bar along the bottom: five screens, one at a time ---- */
  const tabs = ["play", "load", "create", "export", "guide"], shownTab = () => tabs.filter(t => !$("screen-" + t).hidden).join(" ");
  if (document.querySelectorAll(".tabs [role=tab]").length !== 5 || [...document.querySelectorAll(".tabs [role=tab] span")].map(e => e.textContent).join(" ") !== "Play Load Create Export Guide") fail("the bar should hold Play, Load, Create, Export, Guide");
  if (shownTab() !== "play" || $("tab-play").getAttribute("aria-selected") !== "true") fail("Play should be showing");
  for (const t of tabs) {
    $("tab-" + t).click();
    if (shownTab() !== t || $("tab-" + t).getAttribute("aria-selected") !== "true" || document.querySelectorAll('.tabs [aria-selected="true"]').length !== 1) fail("screen " + t + " did not show alone");
    if ($("bar-title").textContent.toLowerCase() !== t || window.location.hash !== "#" + t) fail("title or address for " + t);
  }
  /* away from Play the computer keyboard must not reach the game */
  $("tab-load").click();
  const before = painted.length, scansBefore = snapshot().keys.length;
  kb("keydown", "Enter"); kb("keyup", "Enter");
  if (painted.length !== before || snapshot().keys.length !== scansBefore || snapshot().tab !== "load") fail("a key pressed on the Load screen reached the game");

  /* ---- Load: the games list ---- */
  const games = () => [...document.querySelectorAll("#lib .game")];
  if (games().length !== 2 || !/Alder Ridge/.test(games()[0].textContent) || !/The Lost Sock/.test(games()[1].textContent)) fail("the games list should hold both games");
  if (!games()[0].classList.contains("on") || games()[0].querySelector('[data-act="play"]').textContent !== "Playing") fail("the running game is not marked");
  if (!$("files").hidden) fail("the files section should wait until someone asks for it");
  if (games()[0].querySelectorAll(":scope > .acts button").length !== 1 || !games()[0].querySelector("details.more [data-act=files]")) fail("a game card should show one button, with the rest behind More");
  /* Files shows a game's files without starting it */
  games()[1].querySelector('[data-act="files"]').click();
  await until("the starter's files", () => /^The Lost Sock/.test($("files-title").textContent));
  if (!/^3 of 3 files match/.test($("files-summary").textContent) || document.querySelectorAll("#file-rows tr").length !== 3) fail("starter files: " + $("files-summary").textContent);
  if (snapshot().cart !== "alder-ridge") fail("looking at files should not change the running game");
  if ($("files").hidden) fail("asking for a game's files should show them");
  $("download").click(); await wait(50);
  if (saved.filename !== "starter-ti84ce.zip" || !Buffer.from(await saved.data.arrayBuffer()).equals(fs.readFileSync(path.join(root, "build/starter-ti84ce.zip")))) fail("starter zip differs from the build's");
  /* Play on the second game switches screen and runs it on the cartridge player */
  const playerModule = await TiEngine.compile(fs.readFileSync(path.join(root, "build/web/story-player.wasm")));
  const refFor = dirOrVars => { const e = new TiEngine(playerModule); for (const v of dirOrVars) e.addVar(v.name, v.content); return e; };
  const varsIn = dir => fs.readdirSync(dir).filter(f => f.endsWith(".8xv")).sort().map(f => TiFiles.parseTiFile(new Uint8Array(fs.readFileSync(path.join(dir, f)))));
  const hashOf = e => md5(Buffer.from(TiEngine.lcdToRgba(e.lcd, new Uint8Array(320 * 240 * 4))));
  const sameAs = (e, what) => { if (painted[painted.length - 1] !== hashOf(e)) fail(what + ": page and program differ"); };
  games()[1].querySelector('[data-act="play"]').click();
  await until("the starter to run", () => shownTab() === "play" && snapshot().cart === "starter");
  const sock = refFor(varsIn(path.join(root, "release/starter"))); sock.start(); sameAs(sock, "starter title");
  const tapOn = (e, name) => { pointer(key(name), "pointerdown", 1); e.pushKeys(TiEngine.keyState([name])); sameAs(e, name + " down"); pointer(key(name), "pointerup", 1); e.pushKeys(TiEngine.keyState([])); sameAs(e, name + " up"); };
  for (const name of ["enter", "enter", "enter", "2", "enter", "1", "enter", "enter"]) tapOn(sock, name);
  if (sock.status !== "waiting") fail("the starter run ended early");

  /* ---- Load: a game made with the kit, chosen as a file ---- */
  const choose = async files => {
    const input = $("game-file");
    Object.defineProperty(input, "files", { value: files, configurable: true });
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    await until("the file to be read", () => /^(Loaded|Could not)/.test($("game-status").textContent));
    return $("game-status").textContent;
  };
  const fileOf = (name, bytes) => ({ name, arrayBuffer: () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) });
  /* The fixture is a real kit build: Alder Ridge through the cartridge maker, with a setup folder
     that holds notes and somebody else's .8xv, which the page must leave alone. */
  const { execFileSync } = require("child_process"), os = require("os"), zlib = require("zlib");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "page-check-")), extras = path.join(tmp, "extras");
  fs.mkdirSync(path.join(extras, "launcher"), { recursive: true });
  fs.writeFileSync(path.join(extras, "INSTRUCTIONS.txt"), "setup notes\n");
  fs.copyFileSync(path.join(root, "release/starter/LS01S.8xv"), path.join(extras, "launcher", "OTHER.8xv"));
  execFileSync("node", [path.join(root, "kit/tools/make-cartridge.cjs"), path.join(root, "games/alder-ridge"), "--out", path.join(tmp, "out"), "--extras", extras], { stdio: "pipe" });
  const stored = new Uint8Array(fs.readFileSync(path.join(tmp, "out/alder-ridge/alder-ridge-ti84ce.zip"))), inside = TiFiles.listZip(stored);
  if (!inside.some(e => e.name === "setup/launcher/OTHER.8xv") || !inside.some(e => e.name === "ARCART.8xv")) fail("the fixture zip is not what the test expects");
  /* the same files in a compressed zip, inside a folder, as another zip program would write them */
  const deflated = (() => {
    const locals = [], central = []; let offset = 0;
    for (const e of inside) {
      const name = Buffer.from("my game/" + e.name), raw = Buffer.from(e.data), comp = zlib.deflateRawSync(raw), crc = TiFiles.crc32(e.data) >>> 0;
      const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26);
      const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
      locals.push(local, name, comp); central.push(c, name); offset += 30 + name.length + comp.length;
    }
    const dir = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(inside.length, 8); end.writeUInt16LE(inside.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([...locals, dir, end]));
  })();
  let fileGames = 0;
  {
    $("tab-load").click();
    let said = await choose([fileOf("alder-ridge-ti84ce.zip", stored)]);
    if (!/^Loaded ALDER RIDGE: 20 files/.test(said)) fail("loading the kit-made game: " + said);
    if (games().length !== 3 || !/Your file/.test(games()[2].textContent)) fail("the loaded game is not in the list");
    if (!/your files$/.test($("files-title").textContent) || !$("download").hidden || document.querySelectorAll("#file-rows tr").length !== 20) fail("a loaded game's files should be listed without a download");
    games()[2].querySelector('[data-act="play"]').click();
    await until("the loaded game to run", () => shownTab() === "play" && shelfEl.hidden && /ALDER RIDGE/.test($("keylist").getAttribute("aria-label")));
    const mine = refFor(inside.filter(e => /\.8xv$/.test(e.name) && !/^setup\//.test(e.name)).map(e => TiFiles.parseTiFile(e.data)));
    mine.start(); sameAs(mine, "loaded game title");
    for (const name of ["right", "down", "enter", "enter", "1", "enter", "enter", "2", "enter", "1", "enter", "enter", "enter", "clear", "left", "enter", "enter"]) tapOn(mine, name);
    if (snapshot().cart !== null || snapshot().keys !== "") fail("a game from a file must not be kept in saved state");
    $("tab-load").click();
    said = await choose([fileOf("from-another-zip-program.zip", deflated)]);
    if (!/^Loaded ALDER RIDGE: 20 files/.test(said) || games().length !== 4) fail("loading a compressed zip: " + said);
    /* loose .8xv files */
    said = await choose(varsIn(path.join(root, "release/starter")).map(v => fileOf(v.name + ".8xv", new Uint8Array(fs.readFileSync(path.join(root, "release/starter", v.name + ".8xv"))))));
    if (!/^Loaded THE LOST SOCK: 2 files/.test(said)) fail("loading loose files: " + said);
    fileGames = 3;
  }
  /* things that are not a kit game are refused, in words */
  let said = await choose([fileOf("alder-ridge-ti84ce.zip", new Uint8Array(fs.readFileSync(path.join(root, "build/alder-ridge-ti84ce.zip"))))]);  /* the ALDER release: no index, not a kit game */
  if (!/^Could not load that: no game index/.test(said)) fail("a zip with no index should be refused: " + said);
  said = await choose([fileOf("notes.zip", new Uint8Array(Buffer.from("this is not a zip")))]);
  if (!/^Could not load that: not a zip file/.test(said)) fail("a file that is not a zip: " + said);
  const bent = new Uint8Array(fs.readFileSync(path.join(root, "release/starter/LSCART.8xv"))); bent[80] ^= 1;
  said = await choose([fileOf("LSCART.8xv", bent)]);
  if (!/^Could not load that/.test(said)) fail("a damaged file should be refused: " + said);

  /* ---- Create and Export: the exact prompt ---- */
  const base = "I've attached ce-story-kit.zip. It is a kit for making a story game for a TI-84 Plus CE calculator.\n\nPlease unzip it, read START-HERE-CLAUDE.md, and follow it.\n\n";
  const tail = "\n\nAsk me one question at a time. When the game is ready, build it with the kit's tool and give me the zip to download, with setup steps for my calculator.";
  if ($("prompt").value !== base + "What I want: a brand new game of my own." + tail) fail("the plain prompt is not the trialled one: " + JSON.stringify($("prompt").value));
  $("tab-load").click();
  games()[0].querySelector('[data-act="start"]').click();
  if (shownTab() !== "create" || !$("start-remix").checked) fail("Remix should open Create with the remix picked");
  const type = (id, text) => { $(id).value = text; $(id).dispatchEvent(new window.Event("input", { bubbles: true })); };
  type("create-for", "  my twins Leo and Ana,\n who are 9. "); type("create-idea", "a school science fair where something goes wrong the night before.");
  $("create-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  const remixPrompt = base + "What I want: a remix of Alder Ridge, the game that comes in the kit. Keep its characters and pictures and write new stories.\nWho it's for: my twins Leo and Ana, who are 9.\nMy idea: a school science fair where something goes wrong the night before." + tail;
  if (shownTab() !== "export" || $("prompt").value !== remixPrompt) fail("the remix prompt: " + JSON.stringify($("prompt").value));
  $("prompt-copy").click(); await wait(20);
  if (copied !== remixPrompt || !/^Copied/.test($("prompt-status").textContent)) fail("Copy did not hand over the prompt");
  const kept = snapshot();
  if (kept.tab !== "export" || kept.create.start !== "remix" || !/Leo and Ana/.test(kept.create.who)) fail("Create's fields are not kept across a page update");
  /* ---- Export: the kit ---- */
  const kitButton = $("kit-download");
  if (kitButton.hidden || kitButton.disabled) fail("kit download not offered");
  kitButton.click();
  await until("the kit to be saved", () => /^(Saved|Could not)/.test($("kit-status").textContent));
  const kitBuilt = fs.readFileSync(path.join(root, "build/kit/ce-story-kit.zip")), kitGot = Buffer.from(await saved.data.arrayBuffer());
  if (saved.filename !== "ce-story-kit.zip" || !kitGot.equals(kitBuilt)) fail("the page's kit zip differs from the build's: " + $("kit-status").textContent);
  /* ---- the welcome again, then the five steps in a visitor's order ---- */
  $("tab-guide").click(); $("welcome-again").click();
  if (welcome.hidden || shownTab() !== "" || snapshot().welcome !== true) fail("the welcome did not come back");
  $("welcome-try").click();
  await until("the small game to start from the welcome", () => shownTab() === "play" && snapshot().cart === "starter" && shelfEl.hidden);
  const strip = $("tour"), stripText = () => $("tour-text").textContent;
  if (strip.hidden || !/^Step 1 of 5\. Play a game/.test(stripText()) || !snapshot().tour) fail("the steps strip should start at step 1: " + stripText());
  const walk = [["create", 2], ["export", 3], ["load", 4], ["guide", 5]];
  for (const [t, n] of walk) {
    $("tour-next").click();
    if (shownTab() !== t || !stripText().startsWith("Step " + n + " of 5.") || $("tour-bar").style.width !== n * 20 + "%") fail("step " + n + " should be on " + t + ": " + shownTab() + " / " + stripText());
  }
  if ($("tour-next").textContent !== "Done") fail("the last step should end with Done");
  $("tour-next").click();
  if (!strip.hidden || snapshot().tour !== false || shownTab() !== "guide") fail("Done should put the strip away and stay on Guide");
  /* the strip follows the screen when the bar is used instead, and can be put away from any step */
  $("welcome-again").click(); $("welcome-try").click(); $("tab-export").click();
  if (strip.hidden || !stripText().startsWith("Step 3 of 5.")) fail("the strip should follow the bar");
  $("tour-close").click();
  if (!strip.hidden) fail("the strip should close");
  /* every screen opens short: nothing long is on show until it is asked for */
  for (const d of document.querySelectorAll("details")) if (d.open && !d.closest("#screen-export")) fail("a detail is open by default");
  const wordsOnShow = id => { const c = $(id).cloneNode(true); for (const d of c.querySelectorAll("details")) { const sum = d.querySelector("summary"); d.textContent = sum ? sum.textContent : ""; } for (const x of c.querySelectorAll("textarea,table,#files,#lib,.keys,.shelf,.lcd-note,footer")) x.remove(); /* the small print at the very bottom is not counted */ return c.textContent.split(/\s+/).filter(Boolean).length; };
  const words = Object.fromEntries(["welcome", "play", "load", "create", "export", "guide"].map(t => [t, wordsOnShow("screen-" + t)]));
  for (const [t, n] of Object.entries(words)) if (n > 160) fail("screen " + t + " opens with " + n + " words on show");
  console.log(JSON.stringify({ result: "PASS", screens_painted_and_compared: painted.length, key_taps: taps + 9, cartridges: carts.length, games_loaded_from_files: fileGames, words_on_show_per_screen: words, files: summary, zip_bytes: zip.length, zip_sha256: crypto.createHash("sha256").update(zip).digest("hex"), kit_zip_bytes: kitGot.length, kit_zip_sha256: crypto.createHash("sha256").update(kitGot).digest("hex") }, null, 2));
  process.exit(0);
})().catch(e => fail(e.stack || e));
