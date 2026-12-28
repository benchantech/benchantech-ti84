#!/bin/sh
# Builds the story checker (targets/check/explore.c) as WebAssembly: build/web/story-check.wasm.
# It is the cartridge player's own code plus a walk over every reachable state. No pause step:
# nothing in it waits for a key. Needs clang, wasm-ld and wasm-opt as tools/build-web.sh does.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/build/web"; obj="$OUT/obj-check"
WASM_OPT=${WASM_OPT:-wasm-opt}
E="$ROOT/engine/story"; W="$ROOT/targets/web"
mkdir -p "$obj"
CFLAGS="--target=wasm32 -std=gnu17 -O2 -Wall -Wextra -Werror -Wno-unused-function -ffreestanding -nostdlib -fno-builtin -fvisibility=hidden -DSTORY_CART -Dmain=story_main"
INC="-I$W/libc -I$W/include -I$W -I$E/kernel -I$E/cart"
cd "$ROOT"
clang $CFLAGS $INC -c targets/check/explore.c -o "$obj/explore.o"
clang $CFLAGS $INC -c engine/story/kernel/storyteller_kernel.c -o "$obj/kernel.o"
clang $CFLAGS $INC -c engine/story/font/font.c -o "$obj/font.o"
clang $CFLAGS $INC -c targets/web/platform.c -o "$obj/platform.o"
wasm-ld --no-entry --strip-all --gc-sections -z stack-size=65536 --initial-memory=24117248 --max-memory=24117248 \
  -o "$obj/raw.wasm" "$obj/explore.o" "$obj/kernel.o" "$obj/font.o" "$obj/platform.o"
$WASM_OPT "$obj/raw.wasm" -O2 -o "$OUT/story-check.wasm"
sha256sum "$OUT/story-check.wasm"; ls -l "$OUT/story-check.wasm"
