/* The page: five screens picked from the bar along the bottom.
   Play    draws the keypad and the cartridge screen, feeds key presses to the loaded program and
           copies the program's screen to the canvas.
   Load    lists the games, loads one a person made with the maker kit from a file, checks the
           calculator files against their recorded fingerprints and offers them as a zip.
   Create  and Export fill in the prompt for a Claude chat and hand over the maker kit.
   Guide   is words only.
   A first visit opens on a welcome with one button, and a strip of five steps then leads from
   screen to screen: play, describe, take the kit to Claude, test, send to the calculator.
   A cartridge is what a game is on the calculator (one program file and its data files) plus the
   browser build of that same program. engine.js runs the program; cartridges/ holds the data. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };

  /* The keypad, row by row, as on the calculator. [engine key, label, style, spoken name] */
  var ROWS = [
    [["yequ", "y=", "fn", "Y equals"], ["window", "window", "fn"], ["zoom", "zoom", "fn"], ["trace", "trace", "fn"], ["graph", "graph", "fn"]],
    [["2nd", "2nd", "second"], ["mode", "mode"], ["del", "del"]],
    [["alpha", "alpha", "alpha"], ["graphvar", "X,T,θ,n", "", "Variable"], ["stat", "stat"]],
    [["math", "math"], ["apps", "apps"], ["prgm", "prgm"], ["vars", "vars"], ["clear", "clear"]],
    [["recip", "x⁻¹", "", "Reciprocal"], ["sin", "sin"], ["cos", "cos"], ["tan", "tan"], ["power", "^", "", "Power"]],
    [["square", "x²", "", "Square"], ["comma", ",", "", "Comma"], ["lparen", "(", "", "Left parenthesis"], ["rparen", ")", "", "Right parenthesis"], ["div", "÷", "op", "Divide"]],
    [["log", "log"], ["7", "7", "num"], ["8", "8", "num"], ["9", "9", "num"], ["mul", "×", "op", "Multiply"]],
    [["ln", "ln"], ["4", "4", "num"], ["5", "5", "num"], ["6", "6", "num"], ["sub", "−", "op", "Subtract"]],
    [["sto", "sto→", "", "Store"], ["1", "1", "num"], ["2", "2", "num"], ["3", "3", "num"], ["add", "+", "op", "Add"]],
    [[null, "on", "", "On"], ["0", "0", "num"], ["decpnt", ".", "num", "Decimal point"], ["chs", "(−)", "num", "Negative"], ["enter", "enter", "op"]]
  ];
  var DPAD = [["up", "▲", "Up"], ["left", "◀", "Left"], ["right", "▶", "Right"], ["down", "▼", "Down"]];
  var KEYBOARD = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "enter", Escape: "clear", Backspace: "clear", Delete: "clear",
    "0": "0", "1": "1", "2": "2", "3": "3", "4": "4", "5": "5", "6": "6", "7": "7", "8": "8", "9": "9" };
  /* What the keys do while the cartridge screen is up. */
  var SHELF_KEYS = ["up", "down", "enter"];
  var SHELF_HELP = [["▲ ▼", "Choose a cartridge"], ["enter", "Load it"]];

  var canvas = $("lcd"), ctx = canvas.getContext("2d"), image = ctx ? ctx.createImageData(320, 240) : null;
  var shelf = [];         /* the cartridges, from cartridges/index.json */
  var selected = 0;       /* which one the cartridge screen has framed */
  var loaded = {};        /* cartridge id -> its files and compiled program, once fetched */
  var current = null;     /* the cartridge whose program is running */
  var shown = null;       /* the cartridge the files section is about */
  var engine = null, loading = false, downloads = null, downloadsKnown = false;
  var held = {};          /* input source -> engine key name */
  var lastSent = "";      /* the key state the program saw last, as hex */
  var launchKeys = "";    /* the key state at launch, as hex */
  var keyLog = [];        /* every key state since launch, for restoring after a page update */
  var LOG_LIMIT = 6000;
  var fill = false;
  var compact = false;    /* only the keys in use, large */
  var TABS = ["play", "load", "create", "export", "guide"];
  var TITLES = { play: "Play", load: "Load", create: "Create", "export": "Export", guide: "Guide" };
  var tab = "play";
  /* The five steps of the strip, in the order a first-time visitor takes them (not the bar's order). */
  var STEPS = [
    { tab: "play", text: "Play a game. Enter reads on, 1 to 9 choose.", next: "Make yours" },
    { tab: "create", text: "Say what yours is about.", next: "Get the kit" },
    { tab: "export", text: "Take the kit and the prompt to Claude.", next: "I have my zip" },
    { tab: "load", text: "Test your game here.", next: "To the calculator" },
    { tab: "guide", text: "Send it to the calculator.", next: "Done" }
  ];
  var tour = false;       /* the steps strip is showing */
  var seen = false;       /* the welcome has been answered once */
  var welcoming = false;  /* the welcome is up */
  var autoStart = false;  /* start the small game as soon as the games are known */
  var player = null;      /* the cartridge player (STORY), compiled once a game file is loaded */
  var userGames = 0;
  var kit = null, kitZip = null, kitBusy = false;
  var copyDone = false;
  var STORY_KEYS = ["up", "down", "left", "right", "enter", "clear", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
  var STORY_HELP = [["arrows", "Move"], ["enter", "Open, next, confirm"], ["1 to 9", "Pick a choice"], ["clear", "Back, then quit"]];

  function hex(bytes) { var s = "", i; for (i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16); return s; }
  function unhex(text) { var out = new Uint8Array(text.length / 2), i; for (i = 0; i < out.length; i++) out[i] = parseInt(text.substr(i * 2, 2), 16); return out; }
  function number(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function heldKeys() { var names = [], seen = {}, id; for (id in held) if (!seen[held[id]]) { seen[held[id]] = 1; names.push(held[id]); } return names; }

  /* ---- screen ---------------------------------------------------------------------------- */
  function paint() {
    if (!ctx || !engine || !engine.lcd) return;
    TiEngine.lcdToRgba(engine.lcd, image.data);
    ctx.putImageData(image, 0, 0);
  }
  function blank() {
    if (!ctx) return;
    for (var i = 0; i < image.data.length; i += 4) { image.data[i] = image.data[i + 1] = image.data[i + 2] = 0; image.data[i + 3] = 255; }
    ctx.putImageData(image, 0, 0);
  }
  function note(text, action, label) {
    var box = $("lcd-note"), button = $("lcd-note-action");
    $("lcd-note-text").textContent = text || "";
    box.hidden = !text;
    button.hidden = !action;
    button.textContent = label || "";
    button.onclick = action || null;
  }
  function zoomLabel() {
    $("zoom-label").textContent = !current ? "No cartridge loaded." : fill ? "Full width. Tap the screen for exact pixels." : "Exact pixels. Tap the screen to zoom.";
  }
  function setFill(on) {
    fill = !!on;
    $("calc").classList.toggle("fill", fill);
    $("lcd-zoom").setAttribute("aria-pressed", fill ? "true" : "false");
    zoomLabel();
    try { localStorage.setItem("ce-sim.fill", fill ? "1" : "0"); } catch (e) { /* storage is optional */ }
  }
  function setCompact(on, remember) {
    compact = !!on;
    $("calc").classList.toggle("compact", compact);
    $("keys-mode").textContent = compact ? "Show all 49 keys" : "Show only the keys in use";
    $("keys-mode").setAttribute("aria-pressed", compact ? "false" : "true");
    if (remember) { try { localStorage.setItem("ce-sim.keys", compact ? "few" : "all"); } catch (e) { /* storage is optional */ } }
  }
  function setLit(keys) {
    var lit = {}, all = document.querySelectorAll("#keys [data-key]"), i, on;
    keys.forEach(function (k) { lit[k] = 1; });
    for (i = 0; i < all.length; i++) { on = !!lit[all[i].getAttribute("data-key")]; all[i].classList.toggle("lit", on); all[i].classList.toggle("dim", !on); }
  }
  function setHelp(rows, title) {
    var list = $("keylist");
    list.textContent = "";
    list.setAttribute("aria-label", title);
    rows.forEach(function (r) { var li = el("li"); li.appendChild(el("kbd", "", r[0])); li.appendChild(document.createTextNode(" " + r[1])); list.appendChild(li); });
  }

  /* ---- the cartridge screen -------------------------------------------------------------- */
  function drawLabel(target, label) {
    var px = label.px, bytes, i, c = target.getContext("2d"), img;
    if (!px) {
      bytes = TiFiles.fromBase64(label.rgb565_b64); px = label.px = new Uint16Array(label.width * label.height);
      for (i = 0; i < px.length; i++) px[i] = bytes[i * 2] | (bytes[i * 2 + 1] << 8);
    }
    if (!c) return;
    img = c.createImageData(label.width, label.height);
    TiEngine.lcdToRgba(px, img.data);
    c.putImageData(img, 0, 0);
  }
  function renderShelf() {
    var list = $("shelf-list");
    list.textContent = "";
    shelf.forEach(function (c, i) {
      var b = el("button", "cart"), art = el("span", "cart-art"), pic = document.createElement("canvas"), text = el("span", "cart-text");
      b.type = "button";
      b.setAttribute("data-cart", c.id);
      b.setAttribute("aria-label", "Load " + c.title + (c.user ? ", from your file" : ", by " + c.by));
      pic.width = c.label.width; pic.height = c.label.height;
      drawLabel(pic, c.label);
      art.appendChild(pic);
      text.appendChild(el("b", "", c.title));
      text.appendChild(el("span", "cart-blurb", c.blurb));
      text.appendChild(el("span", "cart-meta", c.calculator_files + " files · " + number(c.calculator_bytes) + " bytes"));
      b.appendChild(art); b.appendChild(text);
      b.addEventListener("click", function () { select(i); loadCartridge(c); });
      list.appendChild(b);
    });
    /* The empty slot is shown while it fits on the calculator's screen: beside one game, not two. */
    if (shelf.length < 2) list.appendChild(el("div", "cart-empty", "Empty slot. Load a game you made from the Load screen."));
    $("shelf-count").textContent = shelf.length === 1 ? "1 game" : shelf.length + " games";
    select(selected);
    renderLibrary();
  }
  /* The same games as a list on the Load screen, with what each can do. */
  function renderLibrary() {
    var lib = $("lib");
    lib.textContent = "";
    shelf.forEach(function (c, i) {
      var li = el("li", "game" + (current === c ? " on" : "")), pic = document.createElement("canvas"), acts = el("div", "acts"), b;
      li.setAttribute("data-game", c.id);
      pic.width = c.label.width; pic.height = c.label.height;
      drawLabel(pic, c.label);
      li.appendChild(pic);
      var text = el("div");
      text.appendChild(el("h3", "", c.title));
      text.appendChild(el("p", "what", c.blurb));
      text.appendChild(el("p", "meta", (c.user ? "Your file · " : "By " + c.by + " · ") + c.calculator_files + " files · " + number(c.calculator_bytes) + " bytes"));
      li.appendChild(text);
      /* One plain action on the card; the rest waits behind "More". */
      b = el("button", "btn main", current === c ? "Playing" : "Play"); b.type = "button"; b.setAttribute("data-act", "play");
      b.addEventListener("click", function () { select(i); setTab("play"); if (current !== c) loadCartridge(c); });
      acts.appendChild(b);
      li.appendChild(acts);
      var more = el("details", "more"), extra = el("div", "acts");
      more.appendChild(el("summary", "", "More"));
      b = el("button", "btn", "See its files"); b.type = "button"; b.setAttribute("data-act", "files");
      b.addEventListener("click", function () { inspect(c); });
      extra.appendChild(b);
      if (c.start) {
        b = el("button", "btn", c.start === "remix" ? "Remix it" : "Make one like it"); b.type = "button"; b.setAttribute("data-act", "start");
        b.addEventListener("click", function () { $(c.start === "remix" ? "start-remix" : "start-design").checked = true; updatePrompt(); setTab("create"); });
        extra.appendChild(b);
      }
      more.appendChild(extra);
      li.appendChild(more);
      lib.appendChild(li);
    });
  }
  /* Shows a game's calculator files on the Load screen without starting it. */
  function inspect(c) {
    var done = function (data) { showFiles(c, data); var f = $("files"); f.hidden = false; if (f.scrollIntoView) f.scrollIntoView({ block: "start" }); };
    $("files").hidden = false;
    $("files-summary").textContent = "Loading " + c.title + ".";
    fetchCartridge(c).then(done, function (err) { $("files-summary").textContent = "Could not load " + c.title + ": " + (err && err.message ? err.message : err) + "."; $("files-summary").className = "bad"; });
  }
  function select(i) {
    var carts = document.querySelectorAll("#shelf-list .cart"), k;
    selected = shelf.length ? (i + shelf.length) % shelf.length : 0;
    for (k = 0; k < carts.length; k++) carts[k].classList.toggle("sel", k === selected);
  }
  /* Back to the cartridge screen: no program is running and the keys choose a cartridge. */
  function showShelf(message) {
    engine = null; current = null; keyLog = []; lastSent = ""; launchKeys = "";
    blank();
    note("");
    $("shelf").hidden = false;
    $("shelf-foot").textContent = message || "▲ ▼ choose · enter load";
    $("restart").disabled = true;
    $("eject").disabled = true;
    setLit(SHELF_KEYS);
    setHelp(SHELF_HELP, "Keys on the cartridge screen");
    zoomLabel();
    renderLibrary();
  }
  function shelfKey(key) {
    if (loading || !shelf.length) return;
    if (key === "up") select(selected - 1);
    else if (key === "down") select(selected + 1);
    else if (key === "enter") loadCartridge(shelf[selected]);
  }

  /* ---- loading a cartridge --------------------------------------------------------------- */
  function getJson(path) {
    return fetch(path).then(function (res) { if (!res.ok) throw new Error(path + " did not load (" + res.status + ")"); return res.json(); });
  }
  /* Fetches a cartridge's files and program once, and checks every fingerprint before anything runs. */
  function fetchCartridge(c) {
    if (loaded[c.id]) return Promise.resolve(loaded[c.id]);
    var base = "cartridges/" + c.id + "/";
    return Promise.all([getJson(base + "files.json"), getJson(base + "program.json")]).then(function (got) {
      var wasm = TiFiles.fromBase64(got[1].b64), sum = TiFiles.sha256(wasm);
      if (sum !== c.program_sha256 || got[1].program !== c.program) throw new Error("the program does not match its fingerprint");
      var data = { records: [], vars: [], good: 0, count: 0, total: 0, zip: null, module: null };
      got[0].forEach(function (r) {
        var rec = { name: r.name, kind: r.kind, bytes: TiFiles.fromBase64(r.b64) };
        data.records.push(rec);
        if (r.kind === "text") return;
        rec.sum = TiFiles.sha256(rec.bytes);
        rec.match = c.recorded[r.name] === rec.sum;
        data.count++; data.total += rec.bytes.length; if (rec.match) data.good++;
        if (r.kind === "data" && rec.match) {
          var v = TiFiles.parseTiFile(rec.bytes);
          if (v.type !== TiFiles.TYPE_APPVAR) throw new Error(r.name + " is not a data file");
          data.vars.push(v);
        }
      });
      data.allGood = data.good === data.count && data.count === Object.keys(c.recorded).length;
      return TiEngine.compile(wasm).then(function (module) { data.module = module; loaded[c.id] = data; return data; });
    });
  }
  function loadCartridge(c, saved) {
    if (loading) return;
    loading = true;
    note("Loading " + c.title + ".");
    fetchCartridge(c).then(function (data) {
      loading = false;
      showFiles(c, data);
      if (!data.allGood) throw new Error("a calculator file does not match its fingerprint");
      current = c;
      engine = new TiEngine(data.module);
      data.vars.forEach(function (v) { engine.addVar(v.name, v.content); });
      $("shelf").hidden = true;
      $("eject").disabled = false;
      setLit(c.keys);
      setHelp(c.key_help, "Keys " + c.title + " uses");
      zoomLabel();
      renderLibrary();
      startProgram(saved);
    }).catch(function (err) {
      loading = false;
      note("Could not load " + c.title + ": " + (err && err.message ? err.message : err) + ".", function () { showShelf(""); }, "Back to cartridges");
    });
  }

  /* ---- the running program --------------------------------------------------------------- */
  function afterRun() {
    paint();
    /* On the calculator a program that ends drops you at the home screen. Here, the cartridge screen. */
    if (engine && engine.status === "ended") showShelf(current.program + " ended. Enter runs it again.");
  }
  function failed(err) {
    note("The program stopped: " + (err && err.message ? err.message : err), function () { showShelf(""); }, "Back to cartridges");
  }
  /* Launches the loaded program from the top. With saved keys (after a page update) it replays them. */
  function startProgram(saved) {
    try {
      var kb = TiEngine.keyState(heldKeys()), i, states;
      if (saved && typeof saved.launch === "string" && saved.launch.length === 16) kb = unhex(saved.launch);
      launchKeys = lastSent = hex(kb); keyLog = [];
      engine.start(kb);
      note("");
      $("restart").disabled = false;
      if (saved && typeof saved.keys === "string" && saved.keys.length % 16 === 0 && saved.keys.length <= LOG_LIMIT * 16) {
        states = saved.keys;
        for (i = 0; i < states.length && engine.status === "waiting"; i += 16) { engine.pushKeys(unhex(states.substr(i, 16))); keyLog.push(states.substr(i, 16)); }
        if (keyLog.length) lastSent = keyLog[keyLog.length - 1];
      }
      afterRun();
      if (engine) sendKeys();   /* whatever is held now, if it differs from what the program last saw */
    } catch (err) { failed(err); }
  }
  function sendKeys() {
    var kb, state;
    if (!engine || engine.status !== "waiting") return;
    kb = TiEngine.keyState(heldKeys());
    state = hex(kb);
    if (state === lastSent) return;
    lastSent = state;
    try {
      engine.pushKeys(kb);
      if (keyLog.length <= LOG_LIMIT) keyLog.push(state);
      afterRun();
    } catch (err) { failed(err); }
  }
  function showHeld() {
    var down = {}, keys = document.querySelectorAll("#keys [data-key]"), i;
    heldKeys().forEach(function (k) { down[k] = 1; });
    for (i = 0; i < keys.length; i++) keys[i].classList.toggle("is-down", !!down[keys[i].getAttribute("data-key")]);
  }
  function press(source, key) {
    if (!key) return;
    var fresh = heldKeys().indexOf(key) < 0;
    held[source] = key;
    showHeld();
    if (engine) sendKeys();
    else if (fresh && !$("shelf").hidden) shelfKey(key);
  }
  function release(source) { if (!(source in held)) return; delete held[source]; showHeld(); sendKeys(); }
  function releaseAll() { held = {}; showHeld(); sendKeys(); }

  /* ---- keypad ---------------------------------------------------------------------------- */
  function makeKey(key, label, style, spoken) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "key dim" + (style ? " " + style : "");
    b.textContent = label;
    b.setAttribute("aria-label", spoken || label);
    if (!key) { b.disabled = true; return b; }
    b.setAttribute("data-key", key);
    b.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch (err) { /* capture is a nicety */ }
      press("pointer" + e.pointerId, key);
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (type) {
      b.addEventListener(type, function (e) { release("pointer" + e.pointerId); });
    });
    b.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    /* Space on a focused key holds it, for people using the on-screen keys from a keyboard. */
    b.addEventListener("keydown", function (e) { if (e.key === " " && !e.repeat) { e.preventDefault(); press("space-" + key, key); } });
    b.addEventListener("keyup", function (e) { if (e.key === " ") { e.preventDefault(); release("space-" + key); } });
    return b;
  }
  function buildKeypad() {
    var keys = $("keys"), dpad = document.createElement("div");
    dpad.className = "dpad";
    /* The place of each arrow comes from its own "dir-" class, never from the pressed state. */
    DPAD.forEach(function (d) { var b = makeKey(d[0], d[1], "dir-" + d[0], d[2]); dpad.appendChild(b); });
    ROWS.forEach(function (row, r) {
      row.forEach(function (k) { keys.appendChild(makeKey(k[0], k[1], k[2], k[3])); });
      if (r === 1) keys.appendChild(dpad);
    });
  }
  function bindKeyboard() {
    document.addEventListener("keydown", function (e) {
      var key = KEYBOARD[e.key], t = e.target;
      if (!key || tab !== "play" || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      /* Leave Enter and friends alone on the page's own buttons and links. */
      if (t && t.closest && t.closest("a,button,summary,input,textarea,select") && !t.closest("#keys") && t.id !== "lcd-zoom") return;
      e.preventDefault();
      press("keyboard-" + e.key, key);
    });
    document.addEventListener("keyup", function (e) { release("keyboard-" + e.key); });
    window.addEventListener("blur", releaseAll);
  }

  /* ---- calculator files ------------------------------------------------------------------ */
  function showFiles(c, data) {
    var body = $("file-rows");
    shown = c;
    body.textContent = "";
    data.records.forEach(function (r) {
      if (r.kind === "text") return;
      var tr = el("tr");
      [r.name, r.kind, number(r.bytes.length), r.sum.slice(0, 12) + "…", c.user ? "your file" : r.match ? "matches" : "DIFFERS"].forEach(function (text, i) {
        tr.appendChild(el("td", i === 4 && !c.user ? (r.match ? "ok" : "bad") : "", text));
      });
      body.appendChild(tr);
    });
    if (c.user) {
      $("files-title").textContent = c.title + ": your files";
      $("files-intro").textContent = "These are the " + data.count + " game files you chose. They are already in the zip you have, together with the STORY program that plays them, so there is nothing to download here.";
      $("files-summary").textContent = "Each file's own checksum is good. " + number(data.total) + " bytes in all. There is no recorded list to compare your files with: they are yours.";
      $("files-summary").className = "";
      $("download").textContent = "Download the files (.zip)";
      downloadUi();
      return;
    }
    $("files-title").textContent = c.title + ": take it to the calculator";
    $("files-intro").textContent = "One zip holds the program and its data files: the same " + data.count + " files this page is playing from. A short README and the full fingerprint list come with them. " + c.proof;
    $("files-summary").textContent = data.good + " of " + data.count + " files match their recorded fingerprints. " + number(data.total) + " bytes in all.";
    $("files-summary").className = data.allGood ? "ok" : "bad";
    $("download").textContent = "Download the " + data.count + " files (.zip)";
    downloadUi();
  }
  function downloadUi(message) {
    var button = $("download"), data = shown && loaded[shown.id];
    button.hidden = (downloadsKnown && !downloads) || !!(shown && shown.user);
    button.disabled = !downloads || !data || !data.allGood || !!(shown && shown.user);
    $("download-status").textContent = message !== undefined ? message
      : shown && shown.user ? ""
      : !downloadsKnown ? "Checking whether this view can save files."
      : !downloads ? "This view of the page cannot save files."
      : !data ? "Pick a game first."
      : "";
  }
  function saveError(err) {
    var code = err && err.code;
    return code === "declined" ? "Not saved."
      : code === "rate_limited" ? "A save prompt is already open. Answer it, then try again."
      : code === "host_unavailable" ? "This app cannot save files. Open the page in a browser or on a computer."
      : "Saving is not available in this view.";
  }
  function bindDownload() {
    $("download").addEventListener("click", function () {
      var data = shown && loaded[shown.id];
      if (!downloads || !data || !data.allGood) return;
      if (!data.zip) data.zip = TiFiles.makeZip(data.records.map(function (r) { return { name: r.name, bytes: r.bytes }; }));
      downloadUi("Waiting for you to confirm the save.");
      downloads.save({ filename: shown.zip, data: new Blob([data.zip]) }).then(function () {
        downloadUi("Saved: " + data.count + " calculator files, a README, the fingerprint list and the licence notices.");
      }, function (err) { downloadUi(saveError(err)); });
    });
    var ready = function (d) { downloads = d || null; downloadsKnown = true; downloadUi(); kitUi(); };
    if (self.claude && typeof self.claude.use === "function") self.claude.use("downloads").then(ready, function () { ready(null); });
    else ready(null);
    downloadUi();
  }

  /* ---- a game from a file ----------------------------------------------------------------- */
  function readFile(file) {
    if (file.arrayBuffer) return file.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    return new Promise(function (resolve, reject) { var r = new FileReader(); r.onload = function () { resolve(new Uint8Array(r.result)); }; r.onerror = function () { reject(new Error("could not read " + file.name)); }; r.readAsArrayBuffer(file); });
  }
  function inflate(entry) {
    if (entry.method === 0) return Promise.resolve(entry.data);
    if (entry.method !== 8 || typeof DecompressionStream !== "function") return Promise.reject(new Error("this browser cannot open that kind of zip; choose the .8xv files themselves"));
    return new Response(new Blob([entry.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  /* Every .8xv in the chosen files, looking inside zips: [{ name, bytes }]. */
  function gatherGameFiles(files) {
    var jobs = [];
    Array.prototype.forEach.call(files, function (file) {
      jobs.push(readFile(file).then(function (bytes) {
        if (/\.8xv$/i.test(file.name)) return [{ name: file.name, bytes: bytes }];
        if (!/\.zip$/i.test(file.name)) return [];
        var inner = TiFiles.listZip(bytes).filter(function (e) { return /\.8xv$/i.test(e.name) && !/(^|\/)setup\//i.test(e.name); });
        return Promise.all(inner.map(function (e) { return inflate(e).then(function (data) { return { name: e.name.replace(/^.*\//, ""), bytes: data }; }); }));
      }));
    });
    return Promise.all(jobs).then(function (lists) { return [].concat.apply([], lists); });
  }
  function getPlayer() {
    if (player) return Promise.resolve(player);
    return getJson("cartridges/player.json").then(function (p) {
      var wasm = TiFiles.fromBase64(p.b64);
      if (TiFiles.sha256(wasm) !== p.sha256) throw new Error("the player program does not match its fingerprint");
      return TiEngine.compile(wasm).then(function (module) { player = module; return module; });
    });
  }
  function ascii(bytes, from, max) { var s = "", i; for (i = from; i < from + max && i < bytes.length && bytes[i]; i++) s += String.fromCharCode(bytes[i] & 127); return s; }
  /* Turns chosen files into a cartridge on the shelf, played by the cartridge player. */
  function loadGameFiles(files) {
    var status = $("game-status");
    if (!files || !files.length) return Promise.resolve(null);
    status.textContent = "Reading the file."; status.className = "";
    return Promise.all([gatherGameFiles(files), getPlayer()]).then(function (got) {
      var found = got[0], module = got[1], data = { records: [], vars: [], good: 0, count: 0, total: 0, zip: null, module: module, allGood: true }, seen = {}, indexes = [];
      if (!found.length) throw new Error("no game files in there. Choose the zip your Claude chat made (it holds files ending in .8xv)");
      found.forEach(function (f) {
        var v = TiFiles.parseTiFile(f.bytes);
        if (v.type !== TiFiles.TYPE_APPVAR) throw new Error(f.name + " is not a game data file");
        if (seen[v.name]) throw new Error(v.name + " is in there twice. Choose one game at a time");
        seen[v.name] = 1;
        data.records.push({ name: v.name + ".8xv", kind: ascii(v.content, 0, 7) === "STCART1" ? "index" : ascii(v.content, 0, 7) === "STIRPK2" ? "story" : ascii(v.content, 0, 8) === "STIRART1" ? "pictures" : "data", bytes: f.bytes, sum: TiFiles.sha256(f.bytes), match: true });
        data.vars.push(v); data.count++; data.good++; data.total += f.bytes.length;
        if (ascii(v.content, 0, 7) === "STCART1") indexes.push(v);
      });
      if (!indexes.length) throw new Error("no game index in there (a file ending in CART.8xv). Only games made with the maker kit load here");
      data.records.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
      /* The label is the game's own title screen, drawn by the player. */
      var probe = new TiEngine(module), w = 240, h = 120, px = new Uint16Array(w * h), x, y;
      data.vars.forEach(function (v) { probe.addVar(v.name, v.content); });
      probe.start();
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) px[y * w + x] = probe.lcd[(8 + y) * 320 + 40 + x];
      var title = indexes.length === 1 ? (ascii(indexes[0].content, 16, 24) || indexes[0].name) : indexes.length + " games", name = files[0].name + (files.length > 1 ? " and " + (files.length - 1) + " more" : "");
      var c = { id: "file-" + (++userGames), user: true, title: title, by: "your file", kind: "Story", program: "STORY", blurb: "Loaded from " + name + ".", proof: "", zip: "",
        calculator_files: data.count, calculator_bytes: data.total, keys: STORY_KEYS, key_help: STORY_HELP, recorded: {}, label: { width: w, height: h, px: px } };
      loaded[c.id] = data;
      shelf.push(c);
      renderShelf();
      select(shelf.length - 1);
      showFiles(c, data);
      $("files").hidden = false;
      status.textContent = "Loaded " + title + ": " + data.count + " files. It is in the list above. Press Play.";
      status.className = "ok";
      return c;
    }).catch(function (err) {
      status.textContent = "Could not load that: " + (err && err.message ? err.message : err) + ".";
      status.className = "bad";
      return null;
    });
  }
  function bindGameFile() {
    var input = $("game-file");
    input.addEventListener("change", function () { var files = input.files; loadGameFiles(files).then(function () { try { input.value = ""; } catch (e) { /* some browsers refuse */ } }); });
  }

  /* ---- Create and Export ------------------------------------------------------------------ */
  /* The exact prompt for the Claude chat. Lines the person left empty are left out. */
  function promptText() {
    var remix = $("start-remix").checked, who = $("create-for").value.replace(/\s+/g, " ").trim(), idea = $("create-idea").value.replace(/\s+/g, " ").trim(), lines = [];
    lines.push("I've attached ce-story-kit.zip. It is a kit for making a story game for a TI-84 Plus CE calculator.");
    lines.push("");
    lines.push("Please unzip it, read START-HERE-CLAUDE.md, and follow it.");
    lines.push("");
    lines.push(remix ? "What I want: a remix of Alder Ridge, the game that comes in the kit. Keep its characters and pictures and write new stories."
      : "What I want: a brand new game of my own.");
    if (who) lines.push("Who it's for: " + who);
    if (idea) lines.push("My idea: " + idea);
    lines.push("");
    lines.push("Ask me one question at a time. When the game is ready, build it with the kit's tool and give me the zip to download, with setup steps for my calculator.");
    return lines.join("\n");
  }
  function updatePrompt() {
    $("prompt").value = promptText();
    if (copyDone) { copyDone = false; $("prompt-status").textContent = ""; }
  }
  function copyPrompt() {
    var box = $("prompt"), status = $("prompt-status"), text = box.value;
    var done = function () { copyDone = true; status.textContent = "Copied. Paste it into the Claude chat."; status.className = "ok"; };
    var byHand = function () {
      var ok = false, fold = box.closest ? box.closest("details") : null;
      if (fold) fold.open = true;   /* the prompt has to be on show to be selected */
      try { box.focus(); box.select(); box.setSelectionRange(0, text.length); ok = document.execCommand && document.execCommand("copy"); } catch (e) { ok = false; }
      if (ok) done(); else { status.textContent = "This view will not copy for you. The prompt is selected: copy it by hand."; status.className = ""; }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, byHand);
      else byHand();
    } catch (e) { byHand(); }
  }
  function kitUi(message) {
    var button = $("kit-download");
    button.hidden = downloadsKnown && !downloads;
    button.disabled = !downloads || kitBusy;
    $("kit-status").textContent = message !== undefined ? message
      : !downloadsKnown ? "Checking whether this view can save files."
      : !downloads ? "This view of the page cannot save files. Use the GitHub link: it is the same zip."
      : "";
  }
  /* Fetches the kit's files and zips them here, once. The zip is checked against its fingerprint. */
  function getKit() {
    if (kitZip) return Promise.resolve(kitZip);
    return Promise.all([getJson("kit/kit.json"), getJson("kit/files.json")]).then(function (got) {
      var zip = TiFiles.makeZip(got[1].map(function (f) { return { name: f.path, bytes: TiFiles.fromBase64(f.b64) }; }));
      if (zip.length !== got[0].bytes || TiFiles.sha256(zip) !== got[0].sha256) throw new Error("the kit does not match its fingerprint");
      kit = got[0]; kitZip = zip;
      return zip;
    });
  }
  function bindCreate() {
    ["start-design", "start-remix"].forEach(function (id) { $(id).addEventListener("change", updatePrompt); });
    ["create-for", "create-idea"].forEach(function (id) { $(id).addEventListener("input", updatePrompt); });
    $("create-form").addEventListener("submit", function (e) { e.preventDefault(); updatePrompt(); setTab("export"); });
    $("prompt-copy").addEventListener("click", copyPrompt);
    $("kit-download").addEventListener("click", function () {
      if (!downloads || kitBusy) return;
      kitBusy = true; kitUi("Putting the kit together.");
      getKit().then(function (zip) {
        kitUi("Waiting for you to confirm the save.");
        return downloads.save({ filename: kit.name, data: new Blob([zip]) }).then(function () { kitBusy = false; kitUi("Saved " + kit.name + ": " + kit.files + " files, " + number(kit.bytes) + " bytes."); });
      }).catch(function (err) { kitBusy = false; kitUi(err && err.code ? saveError(err) : "Could not put the kit together: " + (err && err.message ? err.message : err) + "."); });
    });
    updatePrompt();
    kitUi();
  }

  /* ---- the bar along the bottom ----------------------------------------------------------- */
  function remember(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* storage is optional */ } }
  function stepOf(name) { for (var i = 0; i < STEPS.length; i++) if (STEPS[i].tab === name) return i; return -1; }
  function renderTour() {
    var box = $("tour"), i = stepOf(tab), text = $("tour-text");
    box.hidden = !tour || welcoming || i < 0;
    if (box.hidden) return;
    text.textContent = "";
    text.appendChild(el("b", "", "Step " + (i + 1) + " of " + STEPS.length + ". "));
    text.appendChild(document.createTextNode(STEPS[i].text));
    $("tour-next").textContent = STEPS[i].next;
    $("tour-bar").style.width = Math.round((i + 1) * 100 / STEPS.length) + "%";
  }
  function setTour(on) { tour = !!on; remember("ce-sim.tour", tour ? "on" : "off"); renderTour(); }
  function markSeen() { seen = true; remember("ce-sim.seen", "1"); }
  /* The welcome: one sentence and one button, with the bar and the strip out of sight. */
  function showWelcome() {
    releaseAll();
    welcoming = true;
    TABS.forEach(function (t) { $("screen-" + t).hidden = true; });
    $("screen-welcome").hidden = false;
    document.body.setAttribute("data-tab", "welcome");
    $("main").scrollTop = 0;
    renderTour();
  }
  /* Straight into the two-minute game: no list to choose from on a first visit. */
  function startSmallGame() {
    var small = shelf.filter(function (c) { return c.id === "starter"; })[0] || shelf[0];
    if (!small) { autoStart = true; return; }
    autoStart = false;
    select(shelf.indexOf(small));
    if (current !== small) loadCartridge(small);
  }
  function bindWelcome() {
    $("welcome-try").addEventListener("click", function () { markSeen(); setTour(true); setTab("play"); startSmallGame(); });
    $("welcome-skip").addEventListener("click", function () { markSeen(); setTour(false); setTab("play"); });
    $("welcome-again").addEventListener("click", showWelcome);
    $("tour-close").addEventListener("click", function () { setTour(false); });
    $("tour-next").addEventListener("click", function () {
      var i = stepOf(tab);
      if (i < 0 || i === STEPS.length - 1) setTour(false); else setTab(STEPS[i + 1].tab);
    });
  }
  function setTab(name, quiet) {
    if (TABS.indexOf(name) < 0) name = "play";
    if (name !== "play") releaseAll();
    tab = name;
    welcoming = false;
    $("screen-welcome").hidden = true;
    TABS.forEach(function (t) {
      var on = t === name, b = $("tab-" + t);
      $("screen-" + t).hidden = !on;
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    $("bar-title").textContent = TITLES[name];
    document.body.setAttribute("data-tab", name);
    $("main").scrollTop = 0;
    renderTour();
    if (!quiet) { try { if (location.hash !== "#" + name) history.replaceState(null, "", "#" + name); } catch (e) { try { location.hash = name; } catch (e2) { /* the address is a nicety */ } } }
    try { localStorage.setItem("ce-sim.tab", name); } catch (e) { /* storage is optional */ }
  }
  function bindTabs() {
    TABS.forEach(function (t, i) {
      var b = $("tab-" + t);
      b.addEventListener("click", function () { setTab(t); });
      b.addEventListener("keydown", function (e) {
        var to = e.key === "ArrowRight" ? TABS[(i + 1) % TABS.length] : e.key === "ArrowLeft" ? TABS[(i + TABS.length - 1) % TABS.length] : null;
        if (!to) return;
        e.preventDefault(); setTab(to); $("tab-" + to).focus();
      });
    });
    window.addEventListener("hashchange", function () { var h = location.hash.replace(/^#/, ""); if (TABS.indexOf(h) >= 0 && h !== tab) setTab(h, true); });
    /* A frame that grows with the page has no window to fill: let the page scroll instead. */
    if (window.innerHeight && window.innerHeight < 420) document.body.classList.add("flow");
  }

  /* ---- start ----------------------------------------------------------------------------- */
  function boot(saved) {
    var wantFill = false, wantTab = "", wantKeys = "";
    try { wantFill = localStorage.getItem("ce-sim.fill") === "1"; wantKeys = localStorage.getItem("ce-sim.keys") || ""; } catch (e) { /* storage is optional */ }
    if (saved && (saved.keysMode === "few" || saved.keysMode === "all")) wantKeys = saved.keysMode;
    /* On a phone the whole keypad does not fit under the screen, so start with the keys in use. */
    if (wantKeys !== "few" && wantKeys !== "all") wantKeys = window.innerWidth && window.innerWidth < 600 ? "few" : "all";
    if (saved && typeof saved.fill === "boolean") wantFill = saved.fill;
    var hashTab = location.hash.replace(/^#/, ""), wantTour = "";
    try { seen = localStorage.getItem("ce-sim.seen") === "1"; wantTour = localStorage.getItem("ce-sim.tour") || ""; } catch (e) { /* storage is optional */ }
    if (saved && typeof saved.seen === "boolean") seen = seen || saved.seen;
    if (saved && typeof saved.tour === "boolean") wantTour = saved.tour ? "on" : "off";
    tour = wantTour === "on";
    wantTab = hashTab;
    if (TABS.indexOf(wantTab) < 0) wantTab = saved && typeof saved.tab === "string" ? saved.tab : "play";
    if (saved && saved.create) {
      if (saved.create.start === "remix") $("start-remix").checked = true;
      if (typeof saved.create.who === "string") $("create-for").value = saved.create.who.slice(0, 120);
      if (typeof saved.create.idea === "string") $("create-idea").value = saved.create.idea.slice(0, 600);
    }
    buildKeypad();
    bindKeyboard();
    bindDownload();
    bindTabs();
    bindCreate();
    bindGameFile();
    bindWelcome();
    setTab(wantTab, true);
    /* A first visit, or a page update that arrived while the welcome was up, opens on the welcome.
       A link straight to a screen (#guide and so on) goes there instead. */
    if (TABS.indexOf(hashTab) < 0 && (saved && saved.welcome === true || !seen && !(saved && saved.welcome === false))) showWelcome();
    setFill(wantFill);
    setCompact(wantKeys === "few");
    $("keys-mode").addEventListener("click", function () { setCompact(!compact, true); });
    $("lcd-zoom").addEventListener("click", function () { setFill(!fill); });
    $("restart").addEventListener("click", function () { if (engine) startProgram(); });
    $("eject").addEventListener("click", function () { if (current) showShelf(""); });
    if (!ctx) { note("This browser cannot draw the screen."); return; }
    if (typeof WebAssembly !== "object") { note("This browser cannot run the programs (no WebAssembly)."); return; }
    note("Looking for cartridges.");
    getJson("cartridges/index.json").then(function (list) {
      shelf = list;
      renderShelf();
      showShelf("");
      if (autoStart) startSmallGame();
      /* After a page update, put the same cartridge back and replay the keys pressed so far. */
      var again = saved && saved.cart ? shelf.filter(function (c) { return c.id === saved.cart; })[0] : null;
      if (again) { select(shelf.indexOf(again)); loadCartridge(again, saved); }
    }).catch(function (err) {
      note("Could not start: " + (err && err.message ? err.message : err) + ".");
    });
    if (self.claude && self.claude.hot && self.claude.hot.snapshot) {
      self.claude.hot.snapshot(function () {
        /* A game loaded from a file is not kept: its bytes are the person's, and stay out of saved state. */
        var keep = current && !current.user;
        return { v: 4, fill: fill, keysMode: compact ? "few" : "all", tab: tab, seen: seen, tour: tour, welcome: welcoming, cart: keep ? current.id : null, launch: keep ? launchKeys : "", keys: keep && keyLog.length <= LOG_LIMIT ? keyLog.join("") : "",
          create: { start: $("start-remix").checked ? "remix" : "design", who: $("create-for").value, idea: $("create-idea").value } };
      });
    }
  }

  /* Start once: with the state kept across a page update when the host offers it, and without it
     if the host has not answered after a few seconds. */
  var booted = false;
  function bootOnce(saved) { if (booted) return; booted = true; boot(saved || {}); }
  setTimeout(function () { bootOnce({}); }, 4000);
  window.claude?.hot?.ready ? window.claude.hot.ready(bootOnce) : bootOnce(window.claude?.hot?.data ?? {});
})();
