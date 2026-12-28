#!/bin/sh
# Browser builds of the Story engine: the same C files as the calculator builds, compiled to
# WebAssembly with clang, then given pause-and-resume at the key wait with Binaryen's asyncify.
# Needs: clang and wasm-ld 18.1.3, Binaryen 134 (wasm-opt). Set WASM_OPT to its path.
# Output (same input and tool versions give the same bytes):
#   build/web/story-engine.wasm   the Alder Ridge program (twin of ALDER.8xp)
#   build/web/story-player.wasm   the cartridge player (twin of STORY.8xp)
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/build/web"
WASM_OPT=${WASM_OPT:-wasm-opt}
E="$ROOT/engine/story"
W="$ROOT/targets/web"
CFLAGS="--target=wasm32 -std=gnu17 -Oz -Wall -Wextra -Werror -ffreestanding -nostdlib -fno-builtin -fvisibility=hidden"
cd "$ROOT"
build() { # name, object folder, extra flags and include folders
  name=$1; obj="$OUT/$2"; shift 2
  mkdir -p "$obj"
  INC="-I$W/libc -I$W/include -I$W -I$E/kernel $*"
  clang $CFLAGS $INC -c engine/story/src/main.c -o "$obj/main.o"
  clang $CFLAGS $INC -c engine/story/kernel/storyteller_kernel.c -o "$obj/kernel.o"
  clang $CFLAGS $INC -c engine/story/font/font.c -o "$obj/font.o"
  clang $CFLAGS $INC -c targets/web/platform.c -o "$obj/platform.o"
  wasm-ld --no-entry --strip-all --gc-sections -z stack-size=65536 --initial-memory=2424832 --max-memory=2424832 \
    -o "$obj/raw.wasm" "$obj/main.o" "$obj/kernel.o" "$obj/font.o" "$obj/platform.o"
  $WASM_OPT "$obj/raw.wasm" -Oz --asyncify --pass-arg=asyncify-imports@env.web_wait_keys -o "$OUT/$name"
}
build story-engine.wasm obj-alder "-I$E/generated"
build story-player.wasm obj-cart "-DSTORY_CART -I$E/cart"
sha256sum "$OUT/story-engine.wasm" "$OUT/story-player.wasm"
ls -l "$OUT"/*.wasm
