// Two checks before a game is handed over.
//  1. validateGame / validateStory: the game folder is well formed, with messages a person can act on.
//  2. engineCheck: the calculator program's own code (player/story-check.wasm, built from the same
//     C source as STORY.8xp) opens the files just written and walks every state every story can
//     reach: every page laid out and drawn, every choice taken, every ending reached.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { ascii } = require("./pack.cjs");

const LIMITS = Object.freeze({ title: 24, subtitle: 40, stories: 16, tile: 8, cast: 17, badge: 8, scenes: 48, turnsPerScene: 16, choicesPerScene: 9, facts: 64, ending: 50, choiceColumns: 46, choiceLines: 2, proseColumns: 50 });
const ID = /^[a-z][a-z0-9_]{0,47}$/, FACT = /^[A-Z][A-Z0-9_]{0,63}$/, COLOR = /^#[0-9a-fA-F]{6}$/, STYLES = ["normal", "character", "term", "danger", "emphasis"];
// The calculator font draws letters (small ones as capitals), digits and ' , - . / : ?
// Every other character has no shape and shows as a gap the width of a letter.
const blanks = text => [...new Set([...ascii(text)].filter(ch => !/[A-Za-z0-9 ',\-.\/:?]/.test(ch)))];
const foreign = text => [...new Set([...text.normalize("NFKD").replace(/[‘’“”—–…]/g, "")].filter(ch => ch.charCodeAt(0) > 126 && !/\p{M}/u.test(ch)))];

function wrapChoice(text) {
  const words = ascii(text).trim().split(/\s+/), lines = [""];
  for (const word of words) {
    const current = lines.at(-1);
    if (!current) lines[lines.length - 1] = word;
    else if (current.length + 1 + word.length <= LIMITS.choiceColumns) lines[lines.length - 1] += ` ${word}`;
    else lines.push(word);
  }
  return lines;
}

function validateGame(game, dir) {
  const errors = [], warnings = [], fail = (at, m) => errors.push(`${at}: ${m}`);
  const isText = (v, max) => typeof v === "string" && v.length >= 1 && v.length <= max && /^[\x20-\x7e]+$/.test(v);
  if (game.format !== "ce-story-game/1") fail("game.json", 'needs "format": "ce-story-game/1"');
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(game.id ?? "")) fail("game.json", '"id" must be small letters, digits and dashes, like "my-game"');
  if (!isText(game.title, LIMITS.title)) fail("game.json", `"title" must be 1 to ${LIMITS.title} plain characters`);
  if (game.subtitle !== undefined && game.subtitle !== "" && !isText(game.subtitle, LIMITS.subtitle)) fail("game.json", `"subtitle" must be at most ${LIMITS.subtitle} plain characters`);
  if (game.by !== undefined && !isText(game.by, 60)) fail("game.json", '"by" must be at most 60 plain characters');
  for (const key of ["story_prefix", "art_prefix"]) if (!/^[A-Z]{2}$/.test(game[key] ?? "")) fail("game.json", `"${key}" must be two capital letters`);
  if (game.id !== "alder-ridge" && (game.story_prefix === "AR" || game.art_prefix === "AL")) warnings.push('game.json: story_prefix "AR" and art_prefix "AL" belong to Alder Ridge. On a calculator that also holds Alder Ridge, this game would overwrite its files. Choose other letters');
  if (game.id !== "starter" && game.id !== "alder-ridge") {
    if (game.story_prefix === "LS" || game.art_prefix === "LP") warnings.push('game.json: story_prefix "LS" and art_prefix "LP" are the starter game\'s. Choose two letters of your own for each');
    if (game.by === "Ben Chan Tech") warnings.push('game.json: "by" still says Ben Chan Tech, the kit\'s author. Put the name of whoever made this game');
  }
  if (game.credits !== undefined && !(typeof game.credits === "string" && game.credits.length <= 300 && /^[\x20-\x7e]*$/.test(game.credits))) fail("game.json", '"credits" must be at most 300 plain characters');
  for (const text of [game.title, game.subtitle ?? ""]) for (const ch of blanks(text)) warnings.push(`game.json: "${ch}" in "${text}" has no shape in the calculator font and shows as a gap`);

  const backgrounds = Array.isArray(game.backgrounds) ? game.backgrounds : (fail("game.json", '"backgrounds" must be a list (it may be empty)'), []);
  const cast = Array.isArray(game.cast) ? game.cast : (fail("game.json", '"cast" must be a list'), []);
  const stories = Array.isArray(game.stories) ? game.stories : (fail("game.json", '"stories" must be a list'), []);
  const exists = file => typeof file === "string" && !path.isAbsolute(file) && !file.split(/[\\/]/).includes("..") && fs.existsSync(path.join(dir, file));
  const keys = new Set();
  for (const b of backgrounds) {
    if (!ID.test(b.key ?? "")) fail("backgrounds", `key "${b.key}" must be small letters, digits and _`);
    if (keys.has(b.key)) fail("backgrounds", `"${b.key}" is listed twice`); keys.add(b.key);
    if (!exists(b.file)) fail(`background ${b.key}`, `picture file "${b.file}" was not found in the game folder`);
  }
  if (cast.length < 1 || cast.length > LIMITS.cast) fail("cast", `needs 1 to ${LIMITS.cast} members (someone must be in the cast, even a narrator)`);
  const labels = new Set(), names = new Set();
  for (const m of cast) {
    const at = `cast ${m.label}`;
    if (!ID.test(m.label ?? "")) fail("cast", `label "${m.label}" must be small letters, digits and _`);
    if (labels.has(m.label) || keys.has(m.label)) fail(at, "this label is already used by another cast member or a background"); labels.add(m.label);
    if (!isText(m.name, 24) || !/^[A-Za-z]/.test(m.name)) fail(at, '"name" must start with a letter and be at most 24 plain characters');
    if (names.has(m.name)) fail(at, `the name "${m.name}" is used twice`); names.add(m.name);
    if (!COLOR.test(m.color ?? "")) fail(at, '"color" must look like "#3c78db"');
    if (m.badge !== undefined && !isText(m.badge, LIMITS.badge)) fail(at, `"badge" must be at most ${LIMITS.badge} plain characters`);
    if (m.badge === undefined && typeof m.name === "string" && m.name.length > LIMITS.badge && m.portrait) warnings.push(`${at}: the name is longer than ${LIMITS.badge} letters, so the label under the portrait is cut short; add a shorter "badge"`);
    if (m.portrait != null && !exists(m.portrait)) fail(at, `picture file "${m.portrait}" was not found in the game folder`);
  }
  if (stories.length < 1 || stories.length > LIMITS.stories) fail("stories", `needs 1 to ${LIMITS.stories} stories`);
  const numbers = new Set();
  for (const s of stories) {
    const at = `story ${s.number}`;
    if (!Number.isInteger(s.number) || s.number < 1 || s.number > 99) fail("stories", `"number" ${s.number} must be a whole number from 1 to 99`);
    if (numbers.has(s.number)) fail(at, "this number is used twice"); numbers.add(s.number);
    if (!exists(s.file)) fail(at, `story file "${s.file}" was not found in the game folder`);
    if (!isText(s.tile, LIMITS.tile)) fail(at, `"tile" (the name on the title screen) must be 1 to ${LIMITS.tile} plain characters`);
    else for (const ch of blanks(s.tile)) warnings.push(`${at}: "${ch}" in the tile name has no shape in the calculator font and shows as a gap`);
    if (s.color !== undefined && !COLOR.test(s.color)) fail(at, '"color" must look like "#3c78db"');
  }
  return { errors, warnings };
}

function validateStory(route, game, where) {
  // Notes are returned as { message, at } so the caller can give each once with a count.
  const errors = [], warnings = [], fail = (at, m) => errors.push(`${where} ${at}: ${m}`), warn = (at, m) => warnings.push({ message: m, at: `${where} ${at}` });
  if (route.schema_version !== "storyteller.route-script/1") { fail("", 'needs "schema_version": "storyteller.route-script/1"'); return { errors, warnings }; }
  for (const key of ["speakers", "facts", "entry_scene_id", "scenes"]) if (route[key] === undefined) fail("", `missing "${key}"`);
  if (errors.length) return { errors, warnings };
  if (typeof route.speakers !== "object" || Array.isArray(route.speakers)) fail("speakers", "must be an object");
  if (!Array.isArray(route.facts) || !Array.isArray(route.scenes) || !route.scenes.length) { fail("", '"facts" must be a list and "scenes" a list with at least one scene'); return { errors, warnings }; }
  const castByLabel = new Map(game.cast.map(m => [m.label, m])), backgrounds = new Set(game.backgrounds.map(b => b.key));
  for (const [id, speaker] of Object.entries(route.speakers)) {
    if (!speaker || typeof speaker.name !== "string" || !speaker.name) fail(`speaker ${id}`, 'needs a "name"');
    if (speaker?.portrait != null) {
      if (!castByLabel.has(speaker.portrait)) fail(`speaker ${id}`, `portrait "${speaker.portrait}" is not a cast label in game.json`);
      else if (!castByLabel.get(speaker.portrait).portrait) fail(`speaker ${id}`, `cast member "${speaker.portrait}" has no portrait picture in game.json; use "portrait": null`);
    }
  }
  const facts = new Set(route.facts);
  if (facts.size !== route.facts.length) fail("facts", "a fact is listed twice");
  if (facts.size > LIMITS.facts) fail("facts", `${facts.size} facts; one story remembers at most ${LIMITS.facts}`);
  for (const fact of facts) if (!FACT.test(fact)) fail("facts", `"${fact}" must be capitals, digits and _, like "TOOK_THE_KEY"`);
  if (route.scenes.length > LIMITS.scenes) fail("scenes", `${route.scenes.length} scenes; one story holds at most ${LIMITS.scenes}`);
  const sceneIds = new Set(), choiceIds = new Set(), turnIds = new Set(), used = new Set(), settable = new Set();
  for (const scene of route.scenes) { if (typeof scene.id !== "string" || !scene.id) fail("scenes", 'every scene needs an "id"'); if (sceneIds.has(scene.id)) fail(`scene ${scene.id}`, "this id is used twice"); sceneIds.add(scene.id); }
  if (!sceneIds.has(route.entry_scene_id)) fail("", `entry_scene_id "${route.entry_scene_id}" is not a scene`);
  const checkFacts = (at, list) => { for (const fact of list ?? []) { used.add(fact); if (!facts.has(fact)) fail(at, `fact "${fact}" is not in the "facts" list`); } };
  const checkRequires = (at, requires) => { if (requires == null) return; if (typeof requires !== "object") return fail(at, '"requires" must be an object with "all", "any", "none" lists'); for (const k of Object.keys(requires)) if (!["all", "any", "none"].includes(k)) fail(at, `"requires" has an unknown part "${k}"`); checkFacts(at, requires.all); checkFacts(at, requires.any); checkFacts(at, requires.none); };
  const checkText = (at, text) => { for (const ch of blanks(text)) warn(at, `${ch === '"' ? "the quotation mark" : `"${ch}"`} has no shape in the calculator font and shows as a gap`); for (const ch of foreign(text)) warn(at, `"${ch}" cannot be shown and appears as "?"`); };
  for (const scene of route.scenes) {
    const at = `scene ${scene.id}`;
    if (scene.background != null && !backgrounds.has(scene.background)) fail(at, `background "${scene.background}" is not in game.json`);
    const continuations = ["choices", "next", "ending"].filter(key => scene[key] !== undefined && scene[key] !== null);
    if (continuations.length !== 1) fail(at, 'needs exactly one of "choices", "next" or "ending"');
    if (!Array.isArray(scene.turns)) { fail(at, '"turns" must be a list'); continue; }
    if (!scene.turns.length && scene.ending === undefined) fail(at, "needs at least one turn (a page of text)");
    if (scene.turns.length > LIMITS.turnsPerScene) fail(at, `${scene.turns.length} turns; a scene holds at most ${LIMITS.turnsPerScene}. Continue in a new scene with "next"`);
    if (scene.next !== undefined && !sceneIds.has(scene.next)) fail(at, `next scene "${scene.next}" does not exist`);
    if (scene.ending !== undefined) {
      if (typeof scene.ending !== "string" || !scene.ending || ascii(scene.ending).length > LIMITS.ending) fail(at, `"ending" is the one line shown under ENDING; it must be 1 to ${LIMITS.ending} characters`);
      else checkText(`${at} ending`, scene.ending);
    }
    if (scene.choices !== undefined) {
      if (!Array.isArray(scene.choices) || !scene.choices.length) { fail(at, '"choices" must be a list with at least one choice'); continue; }
      if (scene.choices.length > LIMITS.choicesPerScene) fail(at, `${scene.choices.length} choices; a scene offers at most ${LIMITS.choicesPerScene}`);
      for (const choice of scene.choices) {
        const cat = `${at} choice ${choice.id}`;
        if (typeof choice.id !== "string" || !choice.id) fail(at, 'every choice needs an "id"');
        if (choiceIds.has(choice.id)) fail(cat, "this choice id is already used in this story; ids must differ across the whole story"); choiceIds.add(choice.id);
        if (typeof choice.text !== "string" || !choice.text.trim()) fail(cat, 'needs "text"');
        else { checkText(cat, choice.text); const lines = wrapChoice(choice.text); if (lines.length > LIMITS.choiceLines || lines.some(l => l.length > LIMITS.choiceColumns)) fail(cat, `the text needs more than ${LIMITS.choiceLines} lines of ${LIMITS.choiceColumns} characters; shorten it`); }
        if (!sceneIds.has(choice.next)) fail(cat, `next scene "${choice.next}" does not exist`);
        checkRequires(cat, choice.requires); checkFacts(cat, choice.set); checkFacts(cat, choice.clear);
        for (const fact of choice.set ?? []) settable.add(fact);
        if (choice.next_by !== undefined && !Array.isArray(choice.next_by)) fail(cat, '"next_by" must be a list');
        for (const branch of Array.isArray(choice.next_by) ? choice.next_by : []) { if (!sceneIds.has(branch.next)) fail(cat, `next_by scene "${branch.next}" does not exist`); if (!branch.requires) fail(cat, 'every next_by entry needs "requires"'); checkRequires(cat, branch.requires); }
      }
    }
    for (const turn of scene.turns) {
      const tat = `${at} turn ${turn.id}`;
      if (typeof turn.id !== "string" || !turn.id) fail(at, 'every turn needs an "id"');
      if (turnIds.has(turn.id)) fail(tat, "this turn id is used twice"); turnIds.add(turn.id);
      if (turn.background != null && !backgrounds.has(turn.background)) fail(tat, `background "${turn.background}" is not in game.json`);
      checkRequires(tat, turn.requires);
      for (const slot of Object.keys(turn.portraits ?? {})) if (slot !== "left" && slot !== "right") fail(tat, `portraits has an unknown slot "${slot}"; use "left" and "right"`);
      for (const slot of ["left", "right"]) { const id = turn.portraits?.[slot]; if (id == null) continue; if (!route.speakers[id]) fail(tat, `${slot} portrait "${id}" is not in "speakers"`); else if (!route.speakers[id].portrait) fail(tat, `${slot} portrait "${id}" has no picture ("portrait" is null in "speakers")`); }
      if (!Array.isArray(turn.paragraphs) || !turn.paragraphs.length) { fail(tat, "needs at least one paragraph"); continue; }
      for (const paragraph of turn.paragraphs) {
        if (paragraph.speaker != null && !route.speakers[paragraph.speaker]) fail(tat, `speaker "${paragraph.speaker}" is not in "speakers"`);
        if (!Array.isArray(paragraph.spans) || !paragraph.spans.length) { fail(tat, 'a paragraph needs "spans"'); continue; }
        for (const span of paragraph.spans) {
          if (!STYLES.includes(span.style)) fail(tat, `text style "${span.style}" is not one of ${STYLES.join(", ")}`);
          if (typeof span.text !== "string" || !span.text.length) fail(tat, "a span has no text"); else checkText(tat, span.text);
        }
      }
    }
  }
  for (const fact of facts) if (!used.has(fact)) warn("facts", `"${fact}" is declared but never used`);
  for (const fact of used) if (facts.has(fact) && !settable.has(fact)) warn("facts", `"${fact}" is tested but no choice ever sets it`);
  return { errors, warnings };
}

const CODES = ["ok", "open", "no_scene", "advance", "layout", "choice_missing", "choice_overlap", "choice_rejected", "too_many_states", "ending_unreachable", "image", "no_cart", "scene_unreachable", "empty_screen"];
// files: [{ name, payload }] exactly as they will sit on the calculator. stories: [{ number, route, where }].
function engineCheck(wasmBytes, files, stories) {
  const instance = new WebAssembly.Instance(new WebAssembly.Module(wasmBytes), { env: { web_wait_keys() {} } });
  const x = instance.exports, mem = () => new Uint8Array(x.memory.buffer);
  for (const file of files) {
    const at = x.web_var_new(file.payload.length);
    if (!at) throw new Error(`the checker has no room for ${file.name}`);
    mem().set(file.payload, at);
    const nameAt = x.web_var_name();
    for (let i = 0; i < 8; i++) mem()[nameAt + i] = i < file.name.length ? file.name.charCodeAt(i) : 0;
    mem()[nameAt + 8] = 0;
  }
  const problems = [], results = [];
  const found = x.explore_scan();
  if (found !== 1) return { problems: [`the program found ${found} game index files where exactly one was written`], results };
  const tiles = x.explore_cart(0);
  if (tiles !== stories.length) return { problems: [`the program read ${tiles} stories from the index; ${stories.length} were written`], results };
  for (let tile = 0; tile < tiles; tile++) {
    const number = x.explore_story_number(tile), story = stories.find(s => s.number === number);
    if (!story) { problems.push(`title screen tile ${tile + 1} points at story ${number}, which was not written`); continue; }
    const code = x.explore_story(tile), out = new Uint32Array(x.memory.buffer, x.explore_out(), 8), [, states, endings, endingsInFile, a, b, pages, mostPages] = out;
    const scene = n => story.route.scenes[n - 1]?.id ?? `#${n}`, where = story.where;
    if (code !== 0) {
      const bank = (() => { const at = x.explore_bank_error(), m = mem(); let s = ""; for (let i = at; m[i]; i++) s += String.fromCharCode(m[i]); return s; })();
      const message = {
        open: `the program could not open the story file (its error code: ${bank || "none"})`,
        no_scene: `the story reaches scene number ${a}, which does not exist`,
        advance: `scene ${scene(a)}: the story gets stuck here. In some history no choice is available and there is nowhere to go on to`,
        layout: `scene ${scene(a)}, turn ${story.route.scenes[a - 1]?.turns[b - 1]?.id ?? b}: too much text for one turn (more than 24 lines or 12 screens). Split it into two turns`,
        choice_missing: `scene ${scene(a)}: choice ${b} could not be drawn`,
        choice_overlap: `scene ${scene(a)}: the choices do not fit on the screen. With choice ${b} the list runs past the bottom. Use fewer choices or shorter (one-line) texts`,
        choice_rejected: `scene ${scene(a)}: the program refused choice ${b}`,
        too_many_states: "the story has too many different histories to check (over 200,000). Use fewer facts that combine freely",
        ending_unreachable: `only ${a} of the ${b} endings can be reached`,
        image: `picture ${a} of this story could not be drawn (its error code: ${bank || "none"})`,
        no_cart: "the story is not in the index",
        scene_unreachable: `scene ${scene(a)} can never be reached`,
        empty_screen: `scene ${scene(a)}: in some history every turn here is hidden by its "requires" and there is no choice, so the player would see an empty screen`,
      }[CODES[code]] ?? `checker code ${code}`;
      problems.push(`${where}: ${message}`);
    }
    results.push({ number, ok: code === 0, states, endings_reached: endings, endings: endingsInFile, screens_of_text: pages, most_screens_in_one_turn: mostPages });
  }
  return { problems, results };
}
module.exports = { validateGame, validateStory, engineCheck, LIMITS };
