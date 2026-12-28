#ifndef WEB_PLATFORM_H
#define WEB_PLATFORM_H
#include <stdint.h>
/* Room for stored files. The calculator measured in the project's notes had about 1.78 MB of free
   archive; a set has to fit there too, so this is a ceiling for the preview, not a target. */
#define WEB_ARCHIVE_BYTES (2u * 1024u * 1024u)
#define WEB_MAX_VARS 64
#define WEB_MAX_SLOTS 5
#define WEB_PAUSE_BYTES 16384u
#ifdef __wasm__
#define WEB_EXPORT(name) __attribute__((export_name(name)))
/* Supplied by the page: fill kb[0..7] with the next key state, pausing the engine if none is waiting. */
__attribute__((import_module("env"), import_name("web_wait_keys"))) void web_wait_keys(uint8_t *kb);
#else
#define WEB_EXPORT(name)
void web_wait_keys(uint8_t *kb);
#endif
#endif
