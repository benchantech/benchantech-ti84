# Calculator build of the Story engine with CEdev v15.0. Run tools/build-ce.sh, or `make` here
# with CEdev/bin first on PATH. The fixed COMMENT keeps the program file byte-for-byte repeatable.
NAME = ALDER
DESCRIPTION = "Alder Ridge"
COMMENT = "ALDER pack-v3 CEdev15"
COMPRESSED = YES
ARCHIVED = YES
SRCDIR = ../../engine/story/src
CFLAGS = -Wall -Wextra -Werror -Oz -I../../engine/story/kernel -I../../engine/story/generated
CXXFLAGS = -Wall -Wextra -Werror -Oz -I../../engine/story/kernel -I../../engine/story/generated
LTOFLAGS = -Wall -Wextra -Werror -Oz
LIBS = fileioc
EXTRA_C_SOURCES = ../../engine/story/font/font.c ../../engine/story/kernel/storyteller_kernel.c
include $(shell cedev-config --makefile)
