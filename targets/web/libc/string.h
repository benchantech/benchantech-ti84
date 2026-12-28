/* The few <string.h> functions the engine calls; platform.c defines them. */
#ifndef WEB_STRING_H
#define WEB_STRING_H
#include <stddef.h>
void *memcpy(void *dst, const void *src, size_t n);
void *memset(void *dst, int c, size_t n);
int memcmp(const void *a, const void *b, size_t n);
size_t strlen(const char *s);
char *strcat(char *dst, const char *src);
int strcmp(const char *a, const char *b);
#endif
