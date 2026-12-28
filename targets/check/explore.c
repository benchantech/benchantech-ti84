/* Story checker: the cartridge player's own loader, text layout and drawing code, walked through
   every state a story can reach, with no person pressing keys. The cartridge maker runs it
   (as WebAssembly) on the files it has just written, so a game is only handed over if the real
   program can open every story, lay out and draw every page and choice, and reach every ending.

   It includes the engine's main.c directly to call its internal functions; nothing in the
   engine is changed or stubbed. */
#include <stddef.h>
#include <stdint.h>
#define main story_main
#include "../../engine/story/src/main.c"
#undef main
#include "platform.h"

enum { EX_OK, EX_OPEN, EX_NO_SCENE, EX_ADVANCE, EX_LAYOUT, EX_CHOICE_MISSING, EX_CHOICE_OVERLAP, EX_CHOICE_REJECTED,
       EX_TOO_MANY_STATES, EX_ENDING_UNREACHABLE, EX_IMAGE, EX_NO_CART, EX_SCENE_UNREACHABLE, EX_EMPTY_SCREEN };
#define EX_STACK 200000u
#define EX_SLOTS (1u << 19)
static storyteller_state_t ex_stack[EX_STACK];
static struct { uint64_t facts; uint16_t scene; uint8_t used; } ex_seen[EX_SLOTS];
static uint8_t ex_scene_seen[MAX_SCENES + 1];
/* A turn's pages depend only on the turn, so each turn is laid out and drawn once. */
static uint8_t ex_turn_done[MAX_TURNS];
/* code, states, endings reached, endings in the file, detail a, detail b, different pages drawn, most pages in one turn */
static uint32_t ex_out[8];

static int seen_insert(uint16_t scene, uint64_t facts) {
  uint32_t h = (uint32_t)(((facts ^ ((uint64_t)scene << 51)) * UINT64_C(0x9E3779B97F4A7C15)) >> 45) & (EX_SLOTS - 1);
  uint32_t tries = 0;
  while (ex_seen[h].used) {
    if (ex_seen[h].scene == scene && ex_seen[h].facts == facts) return 0;
    h = (h + 1) & (EX_SLOTS - 1);
    if (++tries >= EX_SLOTS - 1) return -1;
  }
  ex_seen[h].used = 1; ex_seen[h].scene = scene; ex_seen[h].facts = facts;
  return 1;
}
static int fail(uint32_t code, uint32_t a, uint32_t b) { ex_out[0] = code; ex_out[4] = a; ex_out[5] = b; close_pack(); return (int)code; }

WEB_EXPORT("explore_out") uint32_t *explore_out(void) { return ex_out; }
/* Why the last open failed, as the program would show it after BANK ERROR. */
WEB_EXPORT("explore_bank_error") char *explore_bank_error(void) { return bank_error; }
/* Finds the game indexes among the loaded files. Returns how many. */
WEB_EXPORT("explore_scan") int explore_scan(void) { cart_scan(); return cart_count; }
/* Loads game `index`. Returns its number of stories, or -1. */
WEB_EXPORT("explore_cart") int explore_cart(uint32_t index) { return cart_load((uint8_t)index) ? title_count : -1; }
WEB_EXPORT("explore_story_number") int explore_story_number(uint32_t tile) { return tile < title_count ? title_route[tile] : -1; }

/* Walks story tile `tile` of the loaded game. Returns 0 when everything held. */
WEB_EXPORT("explore_story") int explore_story(uint32_t tile) {
  uint32_t top = 0, i;
  uint16_t k;
  uint32_t terminals = 0, endings = 0;
  for (i = 0; i < 8; i++) ex_out[i] = 0;
  if (tile >= title_count) return fail(EX_NO_CART, tile, 0);
  if (open_pack(title_route[tile]) != PACK_OK) return fail(EX_OPEN, title_route[tile], 0);
  for (k = 0; k < pack.scene_count; k++) terminals += scenes[k].terminal != 0;
  ex_out[3] = terminals;
  for (k = 1; k <= image_count; k++) { /* every picture at the size the program draws it */
    int portrait = cast_for_image((uint8_t)k) >= 0;
    if (!draw_image((uint8_t)k, portrait ? 3 : 80, portrait ? 3 : 0, portrait ? 74 : 160, portrait ? 74 : 80)) return fail(EX_IMAGE, k, 0);
  }
  for (i = 0; i < EX_SLOTS; i++) ex_seen[i].used = 0;
  for (i = 0; i <= MAX_SCENES; i++) ex_scene_seen[i] = 0;
  for (i = 0; i < MAX_TURNS; i++) ex_turn_done[i] = 0;
  ex_stack[top++] = state;
  while (top) {
    uint8_t count = 0, t, p, n, v;
    UiScene *u;
    int fresh;
    state = ex_stack[--top];
    u = current_ui();
    if (!u) return fail(EX_NO_SCENE, state.current_scene_id, 0);
    storyteller_visible_choice_count(&pack, &state, &count);
    /* Nothing to read and nothing to choose: the program would show an empty CHOOSE screen. */
    if (!state.terminal && !count && !u->turn_count) return fail(EX_EMPTY_SCREEN, state.current_scene_id, 0);
    fresh = seen_insert(state.current_scene_id, state.facts);
    if (fresh < 0) return fail(EX_TOO_MANY_STATES, ex_out[1], 0);
    if (!fresh) continue;
    ex_out[1]++;
    u = current_ui();
    for (t = 0; t < u->turn_count; t++) {
      UiTurn *turn = &ui_turns[u->first_turn + visible_turn[t]];
      if (ex_turn_done[u->first_turn + visible_turn[t]]) continue;
      ex_turn_done[u->first_turn + visible_turn[t]] = 1;
      if (!load_text(turn->text_off, turn->text_len) || !build_text_layout(text_buf, &layout_scratch)) return fail(EX_LAYOUT, state.current_scene_id, (uint32_t)visible_turn[t] + 1);
      n = pages_for(t);
      if (n > ex_out[7]) ex_out[7] = n;
      for (p = 0; p < n; p++) { render(t, p, 0); ex_out[6]++; }
    }
    if (state.terminal) {
      render(0, 0, 0);
      if (!ex_scene_seen[state.current_scene_id]) { ex_scene_seen[state.current_scene_id] = 1; endings++; }
      continue;
    }
    ex_scene_seen[state.current_scene_id] = 1;
    if (!count) { /* pages read, nothing to choose: on to the next scene */
      storyteller_state_t before = state;
      if (storyteller_advance(&pack, &state) != STORYTELLER_OK) return fail(EX_ADVANCE, before.current_scene_id, 0);
      if (top >= EX_STACK) return fail(EX_TOO_MANY_STATES, ex_out[1], 1);
      ex_stack[top++] = state;
      continue;
    }
    render(u->turn_count, 0, 0);
    for (v = 1; v <= count; v++) {
      char lines[2][47]; uint8_t styles[2][46], height; int row;
      storyteller_state_t here = state;
      if (!choice_row(v, &row, &height, lines, styles)) return fail(EX_CHOICE_MISSING, state.current_scene_id, v);
      if (row - 2 + height > 218) return fail(EX_CHOICE_OVERLAP, state.current_scene_id, v);
      redraw_choice_cursor((uint8_t)(v - 1), (uint8_t)(v % count));
      if (storyteller_apply_choice(&pack, &state, v) != STORYTELLER_OK) return fail(EX_CHOICE_REJECTED, here.current_scene_id, v);
      if (top >= EX_STACK) return fail(EX_TOO_MANY_STATES, ex_out[1], 1);
      ex_stack[top++] = state;
      state = here;
    }
  }
  ex_out[2] = endings;
  if (endings != terminals) return fail(EX_ENDING_UNREACHABLE, endings, terminals);
  for (k = 1; k <= pack.scene_count; k++) if (!ex_scene_seen[k]) return fail(EX_SCENE_UNREACHABLE, k, 0);
  close_pack();
  return EX_OK;
}
