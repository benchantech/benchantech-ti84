# Calculator build of the cartridge player with CEdev v15.0: one program that plays any story
# game whose files are on the calculator. Run `make` here with CEdev/bin first on PATH.
# The fixed COMMENT keeps the program file byte-for-byte repeatable.
NAME = STORY
DESCRIPTION = "Story player"
COMMENT = "STORY cart-v1 CEdev15"
COMPRESSED = YES
ARCHIVED = YES
SRCDIR = ../../engine/story/src
CFLAGS = -Wall -Wextra -Werror -Oz -DSTORY_CART -I../../engine/story/kernel -I../../engine/story/cart
CXXFLAGS = -Wall -Wextra -Werror -Oz -DSTORY_CART -I../../engine/story/kernel -I../../engine/story/cart
LTOFLAGS = -Wall -Wextra -Werror -Oz
EXTRA_C_SOURCES = ../../engine/story/font/font.c ../../engine/story/kernel/storyteller_kernel.c
include $(shell cedev-config --makefile)
