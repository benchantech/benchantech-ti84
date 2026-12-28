/* Platform layer for running the calculator's Story engine off the calculator.
   The engine (engine/story/src/main.c) is compiled unchanged. This file stands in for the three
   things it asks the calculator for: the screen, the keys and the stored files.

   Two builds use this file:
     - the browser build (WebAssembly), where the page supplies web_wait_keys;
     - the check build (native), where targets/check/driver.c supplies it from a key script.
   Nothing here knows anything about a story. */
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "fileioc.h"
#include "keypadc.h"
#include "sys/lcd.h"
#include "platform.h"

/* ---- screen ---------------------------------------------------------------------------- */
uint16_t web_lcd[320 * 240];
WEB_EXPORT("web_lcd_ptr") uint16_t *web_lcd_ptr(void) { return web_lcd; }
/* FNV-1a over the screen bytes, low byte first. Only the checks use it. */
WEB_EXPORT("web_lcd_hash") uint64_t web_lcd_hash(void) {
  uint64_t h = UINT64_C(14695981039346656037);
  uint32_t i;
  for (i = 0; i < 320u * 240u; i++) {
    h = (h ^ (uint8_t)(web_lcd[i] & 0xFFu)) * UINT64_C(1099511628211);
    h = (h ^ (uint8_t)(web_lcd[i] >> 8)) * UINT64_C(1099511628211);
  }
  return h;
}

/* ---- keys ------------------------------------------------------------------------------ */
/* On the calculator kb_Scan reads the keypad at once and the engine polls it in a loop, far
   faster than a finger moves. Here kb_Scan asks the host for the next scan result, and the host
   may pause the engine until the keys change. The host delivers every key state on two scans in
   a row, so a screen opened by a key press still sees that key held on its first scan, as it
   does on the calculator. */
uint8_t kb_Data[8];
void kb_Scan(void) { web_wait_keys(kb_Data); }
uint8_t kb_AnyKey(void) {
  uint8_t i, any = 0;
  web_wait_keys(kb_Data);
  for (i = 1; i < 8; i++) any |= kb_Data[i];
  return any;
}

/* ---- stored files ---------------------------------------------------------------------- */
/* The host loads each calculator file's variable data into the archive below before the engine
   starts. Handles behave as on the calculator: 1 to 5, at most five open at once, 0 on error. */
static uint8_t archive[WEB_ARCHIVE_BYTES];
static uint32_t archive_used;
typedef struct { char name[9]; uint32_t offset, size; } WebVar;
static WebVar vars[WEB_MAX_VARS];
static uint8_t var_count;
typedef struct { const WebVar *var; uint32_t pos; } WebSlot;
static WebSlot slots[WEB_MAX_SLOTS + 1];

/* Reserves room for one variable and returns where its data goes, or NULL when full. */
WEB_EXPORT("web_var_new") uint8_t *web_var_new(uint32_t size) {
  WebVar *v;
  if (var_count >= WEB_MAX_VARS || size > 65535u || size > WEB_ARCHIVE_BYTES - archive_used) return NULL;
  v = &vars[var_count++];
  memset(v->name, 0, sizeof(v->name));
  v->offset = archive_used;
  v->size = size;
  archive_used += size;
  return archive + v->offset;
}
/* The 8-character name of the variable just reserved; the host writes it here. */
WEB_EXPORT("web_var_name") char *web_var_name(void) { return var_count ? vars[var_count - 1].name : NULL; }

static const WebVar *find_var(const char *name) {
  uint8_t i, k;
  for (i = 0; i < var_count; i++) {
    for (k = 0; k < 8 && name[k] && name[k] == vars[i].name[k]; k++) {}
    if ((k == 8 || !name[k]) && (k == 8 || !vars[i].name[k])) return &vars[i];
  }
  return NULL;
}
uint8_t ti_Open(const char *name, const char *mode) {
  const WebVar *v;
  uint8_t h;
  if (!name || !mode || mode[0] != 'r' || mode[1] == '+') return 0; /* archived files are read-only */
  v = find_var(name);
  if (!v) return 0;
  for (h = 1; h <= WEB_MAX_SLOTS; h++) if (!slots[h].var) { slots[h].var = v; slots[h].pos = 0; return h; }
  return 0;
}
static WebSlot *slot(uint8_t h) { return h >= 1 && h <= WEB_MAX_SLOTS && slots[h].var ? &slots[h] : NULL; }
int ti_Close(uint8_t h) { WebSlot *s = slot(h); if (s) s->var = NULL; return 1; }
size_t ti_Read(void *data, size_t size, size_t count, uint8_t h) {
  WebSlot *s = slot(h);
  size_t want, have;
  if (!s || !size) return 0;
  want = size * count;
  have = (size_t)(s->var->size - s->pos);
  if (want > have) want = have - have % size;
  memcpy(data, archive + s->var->offset + s->pos, want);
  s->pos += (uint32_t)want;
  return want / size;
}
int ti_Seek(int offset, unsigned int origin, uint8_t h) {
  WebSlot *s = slot(h);
  int32_t base, to;
  if (!s) return EOF;
  base = origin == SEEK_SET ? 0 : origin == SEEK_CUR ? (int32_t)s->pos : (int32_t)s->var->size;
  to = base + (int32_t)offset;
  if (to < 0 || to > (int32_t)s->var->size) return EOF;
  s->pos = (uint32_t)to;
  return 0;
}
uint16_t ti_GetSize(uint8_t h) { WebSlot *s = slot(h); return s ? (uint16_t)s->var->size : 0; }
void *ti_GetDataPtr(uint8_t h) { WebSlot *s = slot(h); return s ? archive + s->var->offset + s->pos : NULL; }
#ifdef STORY_CART
/* Only the cartridge build looks for files by their first bytes. */
char *ti_Detect(void **vat_ptr, const char *detect_string) {
  uintptr_t i = (uintptr_t)*vat_ptr;
  size_t n = strlen(detect_string);
  for (; i < var_count; i++) {
    if (vars[i].size >= n && memcmp(archive + vars[i].offset, detect_string, n) == 0) { *vat_ptr = (void *)(i + 1); return vars[i].name; }
  }
  *vat_ptr = (void *)(uintptr_t)var_count;
  return NULL;
}
#endif
WEB_EXPORT("web_open_handles") uint32_t web_open_handles(void) {
  uint32_t n = 0; uint8_t h;
  for (h = 1; h <= WEB_MAX_SLOTS; h++) n += slots[h].var != NULL;
  return n;
}

/* ---- entry ----------------------------------------------------------------------------- */
int main(void);
WEB_EXPORT("web_main") int web_main(void) { return main(); }

#ifdef __wasm__
/* Room for the paused call chain while the engine waits for a key (see tools/build-web.sh). */
static uint32_t pause_area[2 + WEB_PAUSE_BYTES / 4];
WEB_EXPORT("web_pause_area") uint32_t *web_pause_area(void) {
  pause_area[0] = (uint32_t)(uintptr_t)&pause_area[2];
  pause_area[1] = (uint32_t)(uintptr_t)&pause_area[2] + WEB_PAUSE_BYTES;
  return pause_area;
}
/* No C library is linked in the browser build, so the handful of functions the engine calls
   are defined here. Plain byte loops; this file is compiled with -fno-builtin. */
void *memcpy(void *dst, const void *src, size_t n) { uint8_t *d = dst; const uint8_t *s = src; while (n--) *d++ = *s++; return dst; }
void *memset(void *dst, int c, size_t n) { uint8_t *d = dst; while (n--) *d++ = (uint8_t)c; return dst; }
int memcmp(const void *a, const void *b, size_t n) { const uint8_t *x = a, *y = b; for (; n--; x++, y++) if (*x != *y) return *x < *y ? -1 : 1; return 0; }
size_t strlen(const char *s) { size_t n = 0; while (s[n]) n++; return n; }
char *strcat(char *dst, const char *src) { char *d = dst + strlen(dst); while ((*d++ = *src++)) {} return dst; }
#ifdef STORY_CART
int strcmp(const char *a, const char *b) { while (*a && *a == *b) { a++; b++; } return (int)(unsigned char)*a - (int)(unsigned char)*b; }
#endif
#endif
