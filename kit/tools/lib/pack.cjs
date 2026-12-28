// Compiles one story (a "storyteller.route-script/1" JSON document) into the story file the
// calculator program reads: format "STIRPK2" version 5. This is a line-for-line port of the
// script that built the original Alder Ridge story files. README.md says how files built here
// relate to those. Layout notes are in docs/FILE-FORMATS.md.
"use strict";
const { sha256 } = require("./tifile.cjs");
const { rgb565 } = require("./art.cjs");
const MAX_STORY_FILE = 60000;
const TEXT_STYLE = Object.freeze({ normal: 1, speaker: 2, character: 3, term: 4, danger: 5, emphasis: 6 });
// Cast name colours: style code CAST_STYLE_BASE + cast index. 14..30 avoids tab, LF and CR.
const CAST_STYLE_BASE = 14;

function ascii(value) {
  return value.normalize("NFKD").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[—–]/g, "-").replace(/…/g, "...").replace(/[^\x20-\x7e]/g, "?");
}
const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Cast: [{ label, index, name, color, badge }] in game.json order. Every whole-word, case-sensitive
// occurrence of a cast name in prose and choices is drawn in that member's colour.
function castOf(game) {
  return game.cast.map((m, index) => ({ label: m.label, index, name: m.name, color: m.color.toLowerCase(), badge: m.badge ?? m.name.toUpperCase() }));
}
function castNameRanges(cast, text) {
  const byName = new Map(cast.map(member => [member.name, member]));
  const pattern = new RegExp(`(?<![A-Za-z])(${cast.map(member => escapeRegex(member.name)).sort((a, b) => b.length - a.length).join("|")})(?![A-Za-z])`, "g");
  return [...text.matchAll(pattern)].map(match => ({ start: match.index, end: match.index + match[0].length, member: byName.get(match[0]) }));
}

// route: the parsed story; routeBytes: its exact file bytes; art: manifest from buildArt.
function compileStory({ route, routeBytes, game, art, where }) {
  const CAST = castOf(game);
  const fail = message => { throw new Error(`${where}: ${message}`); };
  const sceneIds = new Map(route.scenes.map((scene, i) => [scene.id, i + 1]));
  const allChoices = route.scenes.flatMap(scene => scene.choices || []);
  const choiceIds = new Map(allChoices.map((choice, i) => [choice.id, i + 1]));
  const factIds = new Map(route.facts.map((fact, i) => [fact, i]));
  const backgrounds = [...new Set(route.scenes.flatMap(scene => [scene.background, ...scene.turns.map(turn => turn.background)]).filter(Boolean))];
  // Portrait slots name speakers; the picture is the speaker's portrait label (a cast label).
  const portraitOf = speaker => speaker ? route.speakers[speaker]?.portrait ?? null : null;
  const portraits = [...new Set(route.scenes.flatMap(scene => scene.turns).flatMap(turn => Object.values(turn.portraits || {}).map(portraitOf)).filter(Boolean))];
  const imageKeys = [...backgrounds.map(key => ["background", key]), ...portraits.map(key => ["portrait", key])];
  const imageIndex = new Map(imageKeys.map(([, key], i) => [key, i + 1]));
  if (imageKeys.length > 24) fail(`uses ${imageKeys.length} different pictures; one story can use at most 24`);
  const artEntry = ([kind, key]) => {
    for (const bank of art.banks) for (const entry of bank.entries) if (entry.kind === kind && entry.key === key) return { ...entry, bank: bank.bank };
    fail(`${kind} "${key}" is not in the picture files`);
  };
  const imageTable = imageKeys.map(artEntry);

  function mask(values = []) {
    let result = 0n;
    for (const fact of values) {
      if (!factIds.has(fact)) fail(`unknown fact ${fact}`);
      result |= 1n << BigInt(factIds.get(fact));
    }
    return result;
  }
  // Turn visibility predicates, deduplicated; id 0 means "always shown".
  const predicates = [];
  function predicateId(requires) {
    if (!requires) return 0;
    const key = JSON.stringify({ all: [...(requires.all ?? [])].sort(), any: [...(requires.any ?? [])].sort(), none: [...(requires.none ?? [])].sort() });
    let index = predicates.findIndex(p => p.key === key);
    if (index < 0) { predicates.push({ key, all: mask(requires.all), any: mask(requires.any), none: mask(requires.none) }); index = predicates.length - 1; }
    if (predicates.length > 16) fail("more than 16 different page conditions (turn \"requires\") in one story");
    return index + 1;
  }

  // next_by lowering. A condition is { all:Set, any:Set|null, none:Set } over facts *before* the
  // choice, or the constants TRUE / FALSE. Conditions on facts after the choice are rewritten:
  // a fact the choice sets is true, a fact it clears is false, any other keeps its prior value.
  const TRUE = { all: new Set(), any: null, none: new Set() };
  function afterChoice(requires, choice) {
    const set = new Set(choice.set ?? []), clear = new Set(choice.clear ?? []);
    const value = fact => set.has(fact) ? true : clear.has(fact) ? false : null;
    const all = new Set(), none = new Set();
    for (const fact of requires.all ?? []) { const v = value(fact); if (v === false) return "FALSE"; if (v === null) all.add(fact); }
    for (const fact of requires.none ?? []) { const v = value(fact); if (v === true) return "FALSE"; if (v === null) none.add(fact); }
    let any = null;
    if ((requires.any ?? []).length) {
      const unknown = requires.any.filter(fact => value(fact) === null);
      if (!requires.any.some(fact => value(fact) === true)) { if (!unknown.length) return "FALSE"; any = new Set(unknown); }
    }
    return { all, any, none };
  }
  function negate(condition, at) {
    if (condition === "FALSE") return TRUE;
    const literals = condition.all.size + condition.none.size + (condition.any ? 1 : 0);
    if (literals === 0) return "FALSE";
    if (literals > 1 || condition.all.size > 1) fail(`choice ${at}: this next_by condition is too involved for the calculator; test one fact per next_by entry`);
    if (condition.all.size) return { all: new Set(), any: null, none: new Set(condition.all) };
    if (condition.none.size === 1) return { all: new Set(condition.none), any: null, none: new Set() };
    if (condition.none.size) return { all: new Set(), any: new Set(condition.none), none: new Set() };
    return { all: new Set(), any: null, none: new Set(condition.any) };
  }
  function conjoin(a, b, at) {
    if (a === "FALSE" || b === "FALSE") return "FALSE";
    if (a.any && b.any && [...a.any].sort().join() !== [...b.any].sort().join()) fail(`choice ${at}: next_by needs two different "any" lists at once; simplify it`);
    const result = { all: new Set([...a.all, ...b.all]), any: a.any ?? b.any, none: new Set([...a.none, ...b.none]) };
    for (const fact of result.all) if (result.none.has(fact)) return "FALSE";
    return result;
  }
  const fromRequires = requires => ({ all: new Set(requires?.all ?? []), any: requires?.any?.length ? new Set(requires.any) : null, none: new Set(requires?.none ?? []) });
  // Returns [{ requires, next }] mutually exclusive variants covering exactly the authored behaviour.
  function lowerNextBy(choice) {
    if (!choice.next_by) return [{ requires: choice.requires ?? {}, next: choice.next }];
    const at = choice.id, own = fromRequires(choice.requires), variants = [];
    let earlierFailed = TRUE;
    for (const branch of choice.next_by) {
      const condition = afterChoice(branch.requires, choice);
      const guard = conjoin(conjoin(own, earlierFailed, at), condition, at);
      if (guard !== "FALSE") variants.push({ condition: guard, next: branch.next });
      earlierFailed = conjoin(earlierFailed, negate(condition, at), at);
    }
    const fallback = conjoin(own, earlierFailed, at);
    if (fallback !== "FALSE") variants.push({ condition: fallback, next: choice.next });
    return variants.map(v => ({ next: v.next, requires: { all: [...v.condition.all], any: v.condition.any ? [...v.condition.any] : [], none: [...v.condition.none] } }));
  }

  // Encodes [{ style, text }] as ASCII with zero-width style codes, recolouring every cast name.
  // `current` is the style already in effect.
  function styledBytes(pieces, current = null) {
    const chars = [], styles = [];
    for (const piece of pieces) {
      const style = TEXT_STYLE[piece.style];
      if (!style) fail(`unsupported text style "${piece.style}"`);
      for (const ch of ascii(piece.text)) { chars.push(ch); styles.push(style); }
    }
    for (const range of castNameRanges(CAST, chars.join(""))) for (let i = range.start; i < range.end; i++) styles[i] = CAST_STYLE_BASE + range.member.index;
    const bytes = [];
    chars.forEach((ch, i) => { if (styles[i] !== current) { bytes.push(styles[i]); current = styles[i]; } bytes.push(ch.charCodeAt(0)); });
    return Buffer.from(bytes);
  }
  function turnText(turn) {
    const chunks = [];
    turn.paragraphs.forEach((paragraph, paragraphIndex) => {
      if (paragraphIndex) chunks.push(Buffer.from("\n", "ascii"));
      const pieces = [];
      if (paragraph.speaker) pieces.push({ style: "speaker", text: `${route.speakers[paragraph.speaker]?.name ?? paragraph.speaker}: ` });
      for (const span of paragraph.spans) pieces.push({ style: span.style, text: span.text });
      chunks.push(styledBytes(pieces));
    });
    return Buffer.concat(chunks);
  }
  function pushU16(parts, value) { const b = Buffer.alloc(2); b.writeUInt16LE(value); parts.push(b); }
  function pushI16(parts, value) { const b = Buffer.alloc(2); b.writeInt16LE(value); parts.push(b); }
  function pushU32(parts, value) { const b = Buffer.alloc(4); b.writeUInt32LE(value); parts.push(b); }
  function pushU64(parts, value) { const b = Buffer.alloc(8); b.writeBigUInt64LE(value); parts.push(b); }

  // The story's identity: a hash of everything that decides how it plays.
  const semantic = Buffer.from(JSON.stringify({
    schema: 4,
    ti_text_projection: { version: 5, uppercase_glyphs: true, paragraph_gap: 4, styles: TEXT_STYLE, cast_style_base: CAST_STYLE_BASE, cast: CAST.map(m => [m.label, m.color]) },
    route: route.route_id,
    facts: route.facts,
    scenes: route.scenes.map(scene => ({ id: scene.id, next: scene.next || null, ending: scene.ending || null, background: scene.background, turns: scene.turns.map(turn => ({ id: turn.id, requires: turn.requires || null, background: turn.background || null })), choices: (scene.choices || []).map(choice => ({ id: choice.id, next: choice.next, next_by: choice.next_by || null, requires: choice.requires || {}, set: choice.set || [], clear: choice.clear || [] })) })),
  }));
  const logicalHash = sha256(semantic);
  const packId = BigInt(`0x${logicalHash.slice(0, 16)}`);

  const strings = [];
  let stringBytes = 0;
  function addString(value, at) {
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(ascii(value), "utf8");
    if (bytes.length >= 512) fail(`${at}: ${bytes.length} bytes of text; one page of story (a turn) holds at most 511, colour codes included. Split it into two turns`);
    const record = { offset: stringBytes, length: bytes.length, bytes };
    strings.push(record); stringBytes += bytes.length; return record;
  }

  const turns = [], choices = [], choiceVariants = {}, scenes = [];
  let variantSerial = 0;
  for (const scene of route.scenes) {
    const firstTurn = turns.length;
    for (const turn of scene.turns) {
      const text = addString(turnText(turn), `scene ${scene.id} turn ${turn.id}`);
      turns.push({ text, left: imageIndex.get(portraitOf(turn.portraits?.left)) || 0, right: imageIndex.get(portraitOf(turn.portraits?.right)) || 0, background: turn.background ? imageIndex.get(turn.background) : 0, predicate: predicateId(turn.requires) });
    }
    const firstChoice = choices.length;
    for (const choice of scene.choices || []) {
      const text = addString(styledBytes([{ style: "normal", text: choice.text }], TEXT_STYLE.normal), `scene ${scene.id} choice ${choice.id}`);
      // A lowered next_by choice becomes several mutually exclusive choices. Variants after the
      // first get ids past the authored range.
      lowerNextBy(choice).forEach((variant, k) => {
        const id = k === 0 ? choiceIds.get(choice.id) : allChoices.length + (++variantSerial);
        if (k > 0) choiceVariants[id] = choice.id;
        choices.push({ id, next: sceneIds.get(variant.next), all: mask(variant.requires.all), any: mask(variant.requires.any), none: mask(variant.requires.none), set: mask(choice.set), clear: mask(choice.clear), rel: choice.relationship_delta || 0, text });
      });
    }
    if (choices.length - firstChoice > 9) fail(`scene ${scene.id}: more than 9 choices once next_by is expanded`);
    scenes.push({ id: sceneIds.get(scene.id), firstChoice, choiceCount: choices.length - firstChoice, terminal: scene.ending ? 1 : 0, next: scene.next ? sceneIds.get(scene.next) : 0, firstTurn, turnCount: scene.turns.length, background: imageIndex.get(scene.background) || 0, ending: scene.ending ? addString(scene.ending, `scene ${scene.id} ending`) : { offset: 0, length: 0 } });
  }
  if (scenes.length > 48) fail(`${scenes.length} scenes; one story holds at most 48`);
  if (choices.length > 40) fail(`${choices.length} choices once next_by is expanded; one story holds at most 40`);
  if (turns.length > 128) fail(`${turns.length} turns; one story holds at most 128`);

  const headerSize = 144, imageEntrySize = 20, sceneSize = 20, choiceSize = 52, turnSize = 12, castSize = 12, predicateSize = 24;
  const sceneOffset = headerSize;
  const choiceOffset = sceneOffset + scenes.length * sceneSize;
  const turnOffset = choiceOffset + choices.length * choiceSize;
  const castOffset = turnOffset + turns.length * turnSize;
  const predicateOffset = castOffset + CAST.length * castSize;
  const imageOffset = predicateOffset + predicates.length * predicateSize;
  const stringOffset = imageOffset + imageTable.length * imageEntrySize;
  const parts = [Buffer.alloc(headerSize)];
  const header = parts[0];
  header.write("STIRPK2", 0, "ascii");
  header.writeUInt16LE(5, 8); header.writeUInt16LE(2, 10); header.writeUInt32LE(1, 12);
  header.writeBigUInt64LE(packId, 16); header.writeUInt16LE(sceneIds.get(route.entry_scene_id), 24);
  header.writeUInt16LE(scenes.length, 26); header.writeUInt16LE(choices.length, 28); header.writeUInt16LE(turns.length, 30);
  header.writeUInt8(route.facts.length, 32); header.writeUInt8(imageKeys.length, 33); header.writeUInt8(CAST.length, 34); header.writeUInt32LE(castOffset, 120); header.writeUInt8(predicates.length, 35); header.writeUInt32LE(predicateOffset, 124); header.writeUInt32LE(imageOffset, 128);
  header.writeUInt32LE(sceneOffset, 36); header.writeUInt32LE(choiceOffset, 40); header.writeUInt32LE(turnOffset, 44); header.writeUInt32LE(stringOffset, 48); header.writeUInt32LE(stringBytes, 52);
  Buffer.from(logicalHash, "hex").copy(header, 56); Buffer.from(sha256(routeBytes), "hex").copy(header, 88);
  for (const scene of scenes) {
    pushU16(parts, scene.id); pushU16(parts, scene.firstChoice); parts.push(Buffer.from([scene.choiceCount, scene.terminal])); pushU16(parts, scene.next); pushU16(parts, scene.firstTurn); parts.push(Buffer.from([scene.turnCount, scene.background])); pushU32(parts, scene.ending.offset); pushU16(parts, scene.ending.length); pushU16(parts, 0);
  }
  for (const choice of choices) {
    pushU16(parts, choice.id); pushU16(parts, choice.next); pushU64(parts, choice.all); pushU64(parts, choice.any); pushU64(parts, choice.none); pushU64(parts, choice.set); pushU64(parts, choice.clear); pushI16(parts, choice.rel); pushU32(parts, choice.text.offset); pushU16(parts, choice.text.length);
  }
  // Turn record: text offset, length, left/right portrait, turn background (0 = the scene's),
  // visibility predicate (0 = always), 2 reserved bytes.
  for (const turn of turns) { pushU32(parts, turn.text.offset); pushU16(parts, turn.text.length); parts.push(Buffer.from([turn.left, turn.right, turn.background, turn.predicate])); pushU16(parts, 0); }
  // Cast table: RGB565 name colour, portrait picture index in this story (0 = none), badge name.
  for (const member of CAST) {
    const hex = Number.parseInt(member.color.slice(1), 16), entry = Buffer.alloc(castSize);
    entry.writeUInt16LE(rgb565((hex >> 16) & 255, (hex >> 8) & 255, hex & 255), 0);
    entry.writeUInt8(imageIndex.get(member.label) || 0, 2);
    entry.write(member.badge.slice(0, 8), 4, "ascii");
    parts.push(entry);
  }
  for (const predicate of predicates) { pushU64(parts, predicate.all); pushU64(parts, predicate.any); pushU64(parts, predicate.none); }
  // Picture table: global picture number, picture file number, kind, reserved, offset and length
  // inside the picture file, and the first 8 bytes of the source PNG's SHA-256.
  for (const image of imageTable) {
    const entry = Buffer.alloc(imageEntrySize);
    entry.writeUInt8(image.global_id, 0); entry.writeUInt8(image.bank, 1); entry.writeUInt8(image.kind === "background" ? 1 : 2, 2);
    entry.writeUInt32LE(image.offset, 4); entry.writeUInt32LE(image.length, 8); Buffer.from(image.asset_sha256, "hex").copy(entry, 12, 0, 8);
    parts.push(entry);
  }
  for (const string of strings) parts.push(string.bytes);
  const payload = Buffer.concat(parts);
  if (payload.length > MAX_STORY_FILE) fail(`the story file would be ${payload.length} bytes; the most is ${MAX_STORY_FILE}. Shorten the story or split it into two stories`);
  return { payload, pack_id: packId.toString(16).padStart(16, "0"), counts: { scenes: scenes.length, choices: choices.length, turns: turns.length, facts: route.facts.length, pictures: imageTable.length, page_conditions: predicates.length }, next_by_variants: Object.keys(choiceVariants).length };
}
module.exports = { compileStory, castOf, ascii, TEXT_STYLE, CAST_STYLE_BASE };
