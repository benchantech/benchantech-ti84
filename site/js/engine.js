/* Runs the calculator's Story engine (WebAssembly build of the same C source) and gives it the
   three things it asks a calculator for: a screen, keys and stored files.
   Works in a page (window.TiEngine) and in Node (module.exports) so the checks run this very file. */
(function (root) {
  "use strict";

  var LCD_W = 320, LCD_H = 240;

  /* Key name -> [group, bit], the same table as targets/web/include/keypadc.h and CEdev's keypadc.h. */
  var KEYS = {
    graph: [1, 0], trace: [1, 1], zoom: [1, 2], window: [1, 3], yequ: [1, 4], "2nd": [1, 5], mode: [1, 6], del: [1, 7],
    sto: [2, 1], ln: [2, 2], log: [2, 3], square: [2, 4], recip: [2, 5], math: [2, 6], alpha: [2, 7],
    "0": [3, 0], "1": [3, 1], "4": [3, 2], "7": [3, 3], comma: [3, 4], sin: [3, 5], apps: [3, 6], graphvar: [3, 7],
    decpnt: [4, 0], "2": [4, 1], "5": [4, 2], "8": [4, 3], lparen: [4, 4], cos: [4, 5], prgm: [4, 6], stat: [4, 7],
    chs: [5, 0], "3": [5, 1], "6": [5, 2], "9": [5, 3], rparen: [5, 4], tan: [5, 5], vars: [5, 6],
    enter: [6, 0], add: [6, 1], sub: [6, 2], mul: [6, 3], div: [6, 4], power: [6, 5], clear: [6, 6],
    down: [7, 0], left: [7, 1], right: [7, 2], up: [7, 3]
  };

  /* Asyncify states, as Binaryen defines them. */
  var NORMAL = 0, UNWINDING = 1, REWINDING = 2;

  function TiEngine(module) {
    this.module = module;
    this.instance = null;
    this.status = "idle";        /* idle | waiting | ended | failed */
    this.scans = 0;              /* key states the engine has taken so far */
    this.exitCode = null;
    this._queue = [];
    this._vars = [];
  }

  TiEngine.KEYS = KEYS;
  TiEngine.LCD_W = LCD_W;
  TiEngine.LCD_H = LCD_H;

  TiEngine.compile = function (wasmBytes) { return WebAssembly.compile(wasmBytes); };

  /* Stored files are kept so a restart can load them again into fresh memory. */
  TiEngine.prototype.addVar = function (name, data) {
    if (!/^[A-Z][A-Z0-9]{0,7}$/.test(name)) throw new Error("bad variable name " + name);
    this._vars.push({ name: name, data: data });
  };

  /* Starts the program from the top with fresh memory, like launching it on the calculator.
     launchKeys (8 bytes, optional) is what is held at that moment, such as the key that launched it. */
  TiEngine.prototype.start = function (launchKeys) {
    var self = this;
    this._queue = [];
    this.scans = 0;
    this.exitCode = null;
    this.status = "idle";   /* a restart must begin at the top, not resume the old run's pause */
    this.instance = new WebAssembly.Instance(this.module, { env: { web_wait_keys: function (ptr) { self._waitKeys(ptr); } } });
    var x = this.instance.exports, mem = new Uint8Array(x.memory.buffer);
    this._vars.forEach(function (v) {
      var at = x.web_var_new(v.data.length);
      if (!at) throw new Error("no room for " + v.name);
      mem.set(v.data, at);
      var nameAt = x.web_var_name();
      for (var i = 0; i < 8; i++) mem[nameAt + i] = i < v.name.length ? v.name.charCodeAt(i) : 0;
      mem[nameAt + 8] = 0;
    });
    this._pause = x.web_pause_area();
    this.lcd = new Uint16Array(x.memory.buffer, x.web_lcd_ptr(), LCD_W * LCD_H);
    /* The program's first scans read the keys as they are at launch. */
    var first = launchKeys ? Uint8Array.from(launchKeys) : new Uint8Array(8);
    this._queue.push(first, first);
    this._run();
  };

  /* Hands the engine the next key state (8 bytes, groups 1..7 used) and lets it run until it
     asks for keys again. Returns the status. Every state is delivered, in order.
     Each state is scanned twice. A calculator scans its keys far faster than a finger moves, so
     the engine always sees a held key on more than one scan; when a key press opens a new
     screen, that screen's first scan must still see the key held. Two scans give exactly what
     any larger number gives (tools/check-frames.cjs checks that), and one would not. */
  TiEngine.prototype.pushKeys = function (kb) {
    if (this.status !== "waiting") return this.status;
    var state = Uint8Array.from(kb);
    this._queue.push(state, state);
    this._run();
    return this.status;
  };

  TiEngine.prototype._waitKeys = function (ptr) {
    var x = this.instance.exports;
    if (x.asyncify_get_state() === REWINDING) x.asyncify_stop_rewind();
    else if (!this._queue.length) { x.asyncify_start_unwind(this._pause); return; }
    new Uint8Array(x.memory.buffer, ptr, 8).set(this._queue.shift());
    this.scans++;
  };

  TiEngine.prototype._run = function () {
    var x = this.instance.exports, code;
    try {
      for (;;) {
        if (this.status === "waiting") {
          if (!this._queue.length) return;
          x.asyncify_start_rewind(this._pause);
        }
        this.status = "running";
        code = x.web_main();
        if (x.asyncify_get_state() === UNWINDING) {
          x.asyncify_stop_unwind();
          this.status = "waiting";
          continue;
        }
        this.status = "ended";
        this.exitCode = code;
        return;
      }
    } catch (err) {
      this.status = "failed";
      this.error = err;
      throw err;
    }
  };

  /* Key state bytes for a set of pressed key names. */
  TiEngine.keyState = function (names) {
    var kb = new Uint8Array(8);
    names.forEach(function (n) {
      var k = KEYS[n];
      if (!k) throw new Error("unknown key " + n);
      kb[k[0]] |= 1 << k[1];
    });
    return kb;
  };

  /* The screen as canvas pixels. RGB565 widens to 8 bits a channel by repeating the top bits. */
  TiEngine.lcdToRgba = function (lcd, out) {
    for (var i = 0, o = 0; i < lcd.length; i++, o += 4) {
      var v = lcd[i], r = v >> 11, g = (v >> 5) & 63, b = v & 31;
      out[o] = (r << 3) | (r >> 2);
      out[o + 1] = (g << 2) | (g >> 4);
      out[o + 2] = (b << 3) | (b >> 2);
      out[o + 3] = 255;
    }
    return out;
  };

  TiEngine.prototype.lcdHash = function () { return this.instance.exports.web_lcd_hash(); };
  TiEngine.prototype.openHandles = function () { return this.instance.exports.web_open_handles(); };

  if (typeof module !== "undefined" && module.exports) module.exports = TiEngine;
  else root.TiEngine = TiEngine;
})(typeof self !== "undefined" ? self : this);
