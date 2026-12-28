/* Check build: the same engine and the same platform layer as the browser build, compiled for
   this computer, fed a recorded key script instead of a person. It prints one screen hash per
   key state so tools/check-frames.cjs can compare it, state by state, with the browser build.

   usage: driver FILES_DIR SCRIPT.bin [--repeat SEED] [--dump DIR EVERY]
   SCRIPT.bin is 8 bytes per key state (kb_Data[0..7]). Each state is scanned twice, as the page
   does. With --repeat each state is scanned two to five times, as a calculator polling at some
   other speed would, and the screen after the second scan must not change on the later ones. */
#include <dirent.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "platform.h"

uint16_t *web_lcd_ptr(void);
uint64_t web_lcd_hash(void);
uint8_t *web_var_new(uint32_t size);
char *web_var_name(void);
int web_main(void);

static uint8_t *script; static long script_states, next_state, calls;
static int repeat_mode; static uint32_t rng; static int repeats_left, have_held, scans_of_state; static uint64_t held_hash;
static const char *dump_dir; static long dump_every;
static long repeat_scans;

static void finish(const char *why, int code) {
  printf("END %s %d states=%ld scans=%ld repeat_scans=%ld\n", why, code, next_state, calls, repeat_scans);
  exit(0);
}
static void dump_frame(long index) {
  char path[600]; FILE *f;
  snprintf(path, sizeof(path), "%s/%08ld.raw", dump_dir, index);
  f = fopen(path, "wb"); if (!f) { perror(path); exit(2); }
  fwrite(web_lcd_ptr(), 2, 320 * 240, f); fclose(f);
}
void web_wait_keys(uint8_t *kb) {
  uint64_t h = web_lcd_hash();
  calls++;
  if (have_held && h != held_hash) { printf("FAIL repeat changed the screen at state %ld\n", next_state - 1); exit(3); }
  if (repeats_left > 0) { /* same keys again: from the second scan on the engine must draw nothing new */
    if (scans_of_state >= 2) { held_hash = h; have_held = 1; }
    scans_of_state++;
    repeats_left--; repeat_scans++;
    memcpy(kb, script + (next_state - 1) * 8, 8);
    return;
  }
  have_held = 0;
  /* The engine now waits for state next_state; this is the screen a person would be looking at. */
  if (next_state > 0) {
    printf("%ld %016" PRIx64 "\n", next_state, h);
    if (dump_dir && next_state % dump_every == 0) dump_frame(next_state);
  }
  if (next_state >= script_states) finish("script", 0);
  memcpy(kb, script + next_state * 8, 8);
  next_state++; scans_of_state = 1;
  repeats_left = 1;
  if (repeat_mode) { rng = rng * 1664525u + 1013904223u; repeats_left += (int)((rng >> 24) % 4u); }
}

/* A calculator link file: 55-byte header, one variable entry, checksum. Returns the AppVar's
   content (after its 2-byte size word) or exits on any inconsistency. */
static void load_8xv(const char *path) {
  FILE *f = fopen(path, "rb"); uint8_t *b; long n; uint32_t data_len, var_len, size, i, sum = 0; uint8_t *dst; char *name;
  if (!f) { perror(path); exit(2); }
  fseek(f, 0, SEEK_END); n = ftell(f); fseek(f, 0, SEEK_SET);
  b = malloc((size_t)n); if (!b || fread(b, 1, (size_t)n, f) != (size_t)n) { fprintf(stderr, "read %s\n", path); exit(2); }
  fclose(f);
  if (n < 74 || memcmp(b, "**TI83F*\x1a\x0a", 10) != 0) { fprintf(stderr, "%s: not a calculator file\n", path); exit(2); }
  data_len = b[53] | (uint32_t)b[54] << 8;
  if (55 + data_len + 2 != (uint32_t)n) { fprintf(stderr, "%s: length\n", path); exit(2); }
  for (i = 55; i < 55 + data_len; i++) sum = (sum + b[i]) & 0xFFFFu;
  if (sum != (b[55 + data_len] | (uint32_t)b[56 + data_len] << 8)) { fprintf(stderr, "%s: checksum\n", path); exit(2); }
  var_len = b[57] | (uint32_t)b[58] << 8;
  if (b[59] != 0x15 || (b[70] | (uint32_t)b[71] << 8) != var_len) { fprintf(stderr, "%s: entry\n", path); exit(2); }
  size = b[72] | (uint32_t)b[73] << 8;
  if (size + 2 != var_len) { fprintf(stderr, "%s: size word\n", path); exit(2); }
  dst = web_var_new(size); if (!dst) { fprintf(stderr, "%s: no room\n", path); exit(2); }
  memcpy(dst, b + 74, size);
  name = web_var_name(); memcpy(name, b + 60, 8); name[8] = '\0';
  free(b);
}
static int by_name(const void *a, const void *b) { return strcmp(*(char *const *)a, *(char *const *)b); }

int main(int argc, char **argv) {
  DIR *d; struct dirent *e; char *names[64]; int count = 0, i; FILE *f; long n; char path[600];
  if (argc < 3) { fprintf(stderr, "usage: driver FILES_DIR SCRIPT.bin [--repeat SEED] [--dump DIR EVERY]\n"); return 2; }
  for (i = 3; i < argc; i++) {
    if (!strcmp(argv[i], "--repeat") && i + 1 < argc) { repeat_mode = 1; rng = (uint32_t)strtoul(argv[++i], NULL, 10); }
    else if (!strcmp(argv[i], "--dump") && i + 2 < argc) { dump_dir = argv[++i]; dump_every = atol(argv[++i]); }
  }
  d = opendir(argv[1]); if (!d) { perror(argv[1]); return 2; }
  while ((e = readdir(d)) && count < 64) { size_t l = strlen(e->d_name); if (l > 4 && !strcmp(e->d_name + l - 4, ".8xv")) names[count++] = strdup(e->d_name); }
  closedir(d);
  qsort(names, (size_t)count, sizeof(names[0]), by_name);
  for (i = 0; i < count; i++) { snprintf(path, sizeof(path), "%s/%s", argv[1], names[i]); load_8xv(path); }
  f = fopen(argv[2], "rb"); if (!f) { perror(argv[2]); return 2; }
  fseek(f, 0, SEEK_END); n = ftell(f); fseek(f, 0, SEEK_SET);
  script = malloc((size_t)n); if (!script || fread(script, 1, (size_t)n, f) != (size_t)n) return 2;
  fclose(f); script_states = n / 8;
  finish("exit", web_main());
  return 0;
}
