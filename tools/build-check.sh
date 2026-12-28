#!/bin/sh
# Check build: engine + platform layer + key-script driver, compiled for this computer.
# usage: tools/build-check.sh "gcc -O1" driver-gccO1          the Alder Ridge program
#        tools/build-check.sh "gcc -O1" cart-gccO1 cart       the cartridge player
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
CC=${1:-"cc -O1"}
NAME=${2:-driver}
KIND=${3:-alder}
E="$ROOT/engine/story"; W="$ROOT/targets/web"; O="$ROOT/build/check"
if [ "$KIND" = cart ]; then VARIANT="-DSTORY_CART -I$E/cart"; else VARIANT="-I$E/generated"; fi
mkdir -p "$O/obj-$NAME"
FLAGS="-std=gnu17 -Wall -Wextra -Werror"
$CC $FLAGS -Dmain=story_main -I"$W/include" -I"$W" -I"$E/kernel" $VARIANT -c "$E/src/main.c" -o "$O/obj-$NAME/main.o"
$CC $FLAGS -Dmain=story_main -I"$W/include" -I"$W" $VARIANT -c "$W/platform.c" -o "$O/obj-$NAME/platform.o"
$CC $FLAGS -I"$W" -c "$ROOT/targets/check/driver.c" -o "$O/obj-$NAME/driver.o"
$CC $FLAGS -I"$E/kernel" -c "$E/kernel/storyteller_kernel.c" -o "$O/obj-$NAME/kernel.o"
$CC $FLAGS -c "$E/font/font.c" -o "$O/obj-$NAME/font.o"
$CC -o "$O/$NAME" "$O/obj-$NAME"/*.o
