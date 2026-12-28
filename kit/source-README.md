# Source of the calculator program

`player/STORY.8xp` is built from the C files here with the CE C toolchain (CEdev) v15.0:

```
cd targets/ce-story && make
```

`engine/story/src/main.c` is the Story engine. Built without `STORY_CART` it is the Alder
Ridge program, with its title screen compiled in. Built with `STORY_CART` (this program)
it reads the title screen and file names from a game's index file; the two builds share
every other line. `engine/story/cart/` holds the cartridge-only parts.

`targets/check/explore.c` plus the same engine files, built as WebAssembly, is
`player/story-check.wasm`: the checker the cartridge maker runs on every game.

The full repository, with the browser build, the simulator page and the checks that
compare them, is at https://github.com/benchantech/benchantech-ti84.

The C files are MIT. The finished program also contains parts of CEdev (LGPL-3.0). To use a
changed CEdev, put its `bin` folder first on PATH and run `make` again. See
`THIRD-PARTY-NOTICES.txt` in the kit's top folder.
