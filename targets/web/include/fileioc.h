/* Storage adapter: the subset of CEdev's fileioc that the Story engine uses, read-only.
   A variable NAME is served from the data of the calculator file NAME.8xv, byte for byte. */
#ifndef WEB_FILEIOC_H
#define WEB_FILEIOC_H
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
uint8_t ti_Open(const char *name, const char *mode);
int ti_Close(uint8_t handle);
size_t ti_Read(void *data, size_t size, size_t count, uint8_t handle);
int ti_Seek(int offset, unsigned int origin, uint8_t handle);
uint16_t ti_GetSize(uint8_t handle);
void *ti_GetDataPtr(uint8_t handle);
/* Finds the next stored file whose data starts with detect_string; start with *vat_ptr = NULL. */
char *ti_Detect(void **vat_ptr, const char *detect_string);
#endif
