# TI-84 Plus CE simulator, with Alder Ridge and a story maker kit

By Ben Chan Tech.

A web page that looks like a TI-84 Plus CE and plays calculator games on it, plus the files that
put the same games on a real calculator. The page does not imitate a game. It runs the calculator
program's own C source, compiled a second time for the browser, on the same data files.

The page is laid out like a phone app, with five screens: **Play** (the calculator), **Load** (the
games, and a file picker for a game you made), **Create** and **Export** (a maker kit and an exact
prompt, so a Claude chat can build a story game for you), and **Guide** (getting files onto a
calculator). A first visit opens on a short welcome with one button, and a strip of five steps then
leads through those screens in order. The first game is **Alder Ridge**: one school week told from 16 points of view, with
portraits, backgrounds and numbered choices.

The maker kit is one zip: [`downloads/ce-story-kit.zip`](downloads/ce-story-kit.zip). Attach it to a
Claude chat with the prompt in `kit/README.md`. It is assembled from `kit/` by `npm run kit` and holds tools that turn a folder of
story files and pictures into calculator files, and a second build of the same engine, `STORY`,
that reads its title screen from a small index file so one program plays any story game.

## What is in here

| Folder | What it holds |
|---|---|
| `engine/story/` | The Story engine in plain C: the program (`src/main.c`), the story rules (`kernel/`), its 5×7 font and the title roster. Every build compiles these files unchanged. `cart/` holds the parts only the `STORY` build uses. |
| `targets/ce/` | The calculator build: a CEdev makefile that turns the engine into `ALDER.8xp`. |
| `targets/ce-story/` | The same engine built with `-DSTORY_CART` into `STORY.8xp`, the program for kit-made games. |
| `targets/web/` | The browser build's stand-ins for the three things the engine asks a calculator for: the screen, the keys and the stored files. |
| `targets/check/` | A build for an ordinary computer that plays recorded key presses, used to check the browser build, and `explore.c`, which walks every state a story can reach. |
| `games/` | Game folders: `alder-ridge` (its 16 story scripts and 23 pictures) and `starter` (a small text-only game). The kit builds calculator files from these. |
| `kit/` | The maker kit's own files: the cartridge maker (`tools/`), instructions for Claude, the format reference. |
| `release/alder-ridge/` | The 20 calculator files for Alder Ridge, with their SHA-256 fingerprints. |
| `release/starter/` | The starter game as the kit builds it: `STORY.8xp` and two data files. |
| `cartridges/` | One description per game: its words, its files, its browser program and its recorded fingerprints. |
| `site/` | The simulator page. `site/cartridges/` is built from the descriptions by `npm run site:data`. |
| `downloads/` | The finished maker kit, `ce-story-kit.zip`, ready to give to a Claude chat. `npm run kit` writes it. |
| `tools/` | Build and check scripts. |

## One source, two builds

```
                engine/story (C)
               /                \
   CEdev v15.0, to eZ80      clang 18, to WebAssembly
        ALDER.8xp              story-engine.wasm
               \                /
        the same .8xv data files (stories, pictures)
```

The engine draws every pixel itself into a 320×240 buffer of 16-bit colour, using its own font.
On the calculator that buffer is the LCD. In the browser the page copies it to a canvas.

## Build the calculator program

You need CEdev v15.0 (the `CEdev-Linux.tar.gz` file on the `v15.0` release of
CE-Programming/toolchain; SHA-256 `85f4794a617b134249a9cba8a084414e86e16d2a68377b1d72ace30c636dbdf9`)
unpacked somewhere with no spaces in the path.

```sh
export PATH=/path/to/CEdev/bin:$PATH
cedev-config --version        # must print v15.0
make -C targets/ce
sha256sum targets/ce/bin/ALDER.8xp
```

The result must be 13,174 bytes with SHA-256
`e076110ca7e4158b13843c380b084caca4325041fed9612dad936412923916e0`, the same as
`release/alder-ridge/ALDER.8xp`. It repeats byte for byte because the toolchain version is fixed
and the makefile sets a fixed `COMMENT`; without that line CEdev writes the build time into the file.

## Build the browser engine

You need clang and wasm-ld 18.1.3 and Binaryen 134 (`npm install` gets Binaryen).

```sh
npm install
npm run build:web             # writes build/web/story-engine.wasm
npm run site:data             # packs the engine and the release files for the page
```

With those tool versions the engine is 13,095 bytes, SHA-256
`59f4c8ddb96b8f00fb4bfe7a25b7564e31bce63a587865378be3af1efb940d20`.

Binaryen's asyncify step is what lets the engine stop at its key wait and carry on later. The
calculator program polls the keys in a loop; a browser page cannot sit in a loop, so the page
pauses the engine there until a key changes.

## Cartridges

A calculator has no cartridge slot. A game there is one program file and its data files. On the
page, a cartridge is that same set of files plus the browser build of the same program:

```
site/cartridges/index.json            the cartridge screen's list, with each game's recorded
                                      fingerprints and a label cut from the program's own screen
site/cartridges/<id>/files.json       the calculator files, a README, the fingerprint list
                                      and the third-party licences
site/cartridges/<id>/program.json     the WebAssembly build of the program
```

The page fetches a cartridge's files only when you load it, fingerprints every calculator file in
the browser, and starts the program only if all of them match the recorded list. The download zip
is made from the same bytes.

To add a game, add `cartridges/<id>.json` beside `cartridges/alder-ridge.json`, pointing at its
release folder and its browser program, and run `npm run site:data`. The program has to be built
for both targets from one source, as Alder Ridge's is.

## Checks

```sh
node tools/check-keys.cjs /path/to/CEdev      # the page's 49 key bits equal CEdev's keypadc.h
sh tools/build-check.sh "gcc -O1" driver-gccO1
sh tools/build-check.sh "gcc -O2" driver-gccO2
sh tools/build-check.sh "clang -Oz" driver-clangOz
npm run check:frames                          # browser build against the check builds, screen by screen
npm run check:page                            # the page's own scripts, run without a browser
sh tools/build-check.sh "gcc -O1" cart-gccO1 cart     # and cart-gccO2, cart-clangOz the same way
npm run check:player                          # STORY against ALDER, and against its own check builds
node tools/check-stack.cjs targets/ce-story/obj/lto.s   # worst-case stack; targets/ce/obj/lto.s for ALDER
```

`check:frames` plays recorded key presses (random mashing, and a tour of every story with fixed
choice habits) through the browser build and through each check build, and compares the screen
after every key state. It also re-runs each script with every key state scanned two to five times,
the way a calculator polling at some other speed would see it, and requires the same screens.

## Original files and rebuilt files

There are two sets of Alder Ridge calculator files, and they are not the same bytes.

- **The originals, in `release/alder-ridge/`.** These 20 files were put on a TI-84 Plus CE on
  21 Sep 2026 and worked. They are what the simulator page plays and what its download holds. The
  record covers one calculator and does not say which endings were played.
- **A rebuild from `games/alder-ridge/`.** The public copies of the 16 story sources had private
  project details removed: a folder path and a fingerprint of a private file. No story text,
  choice or picture changed. Because each story file carries a stamp worked out from its source,
  the 16 rebuilt story files differ from the originals in that stamp (up to 72 bytes in the header)
  and in the file checksum. Everything else is the same, byte for byte, and the 3 picture files are
  identical. `npm run kit` checks exactly this and stops if anything else differs.

The program does not use the stamp to play: it ignores the two fingerprints in it, and the story id
only has to be there. On a computer the rebuilt files play the same. **The rebuilt files have not
been run on a calculator.**

## What is proven and what is not

- The calculator files in `release/alder-ridge/` are the original set that ran on a TI-84 Plus CE
  on 21 Sep 2026.
- `ALDER.8xp` rebuilds from this source byte for byte.
- The browser build shows the same screens as ordinary builds of the same source, for every key
  state the checks play.
- **Not proven here:** that the calculator's eZ80 program and the browser build match screen for
  screen. The eZ80 program is not run by any check in this repository. Speed is not matched
  either: the page runs at the browser's speed.
- `kit/tools/` rebuilds Alder Ridge's 19 data files from `games/alder-ridge` to the originals'
  bytes, except the source stamp described above.
- `STORY`'s browser build, playing Alder Ridge, shows the screens the Alder Ridge program's build
  shows, apart from one credit line on the title screen (`npm run check:player`).
- **Not proven here:** `STORY.8xp` has not been run on a calculator at all. `ALDER.8xp` is the
  original file that has; `STORY.8xp` is new.

## The maker kit

```sh
make -C targets/ce-story                      # STORY.8xp: 15,070 bytes with CEdev v15.0
npm run build:web                             # also writes build/web/story-player.wasm
npm run build:checker                         # build/web/story-check.wasm
npm run kit                                   # downloads/ce-story-kit.zip and the page's copy
```

A game is a folder: `game.json`, `stories/*.json`, optional `art/*.png` (`kit/docs/STORY-FORMAT.md`).
`node kit/tools/make-cartridge.cjs games/<id>` checks it, compiles it, and then has the engine's
own code (`story-check.wasm`) open the finished files and walk every reachable state before it
writes the zip. The compiler, picture packer and file wrapper in `kit/tools/lib/` are ports of the
scripts that built the original Alder Ridge files, and `npm run kit` holds their output to those
files, apart from the source stamp.

`kit/START-HERE-CLAUDE.md` is written for a Claude chat: someone attaches the kit zip, pastes the
prompt from the page's Export screen, and the chat interviews them, writes the game folder, builds
it and hands back one zip. The launcher (arTIfiCE) and the CE C libraries are other people's work
and are not in the kit; the instructions send the chat to their official pages.

## Putting Alder Ridge on a calculator

See `release/README.txt`. In short: back up, have arTIfiCE and the CE C libraries on the
calculator, send all 20 files to Archive with TI Connect CE, start `ALDER`.

## Licence and credit

Ben Chan Tech's code: MIT (`LICENSE`). Alder Ridge stories and pictures: CC BY 4.0
(`LICENSE-CONTENT.md`). The pictures were made by Ben Chan Tech using GPT image tools.

`ALDER.8xp` and `STORY.8xp` also contain parts of CEdev (LGPL-3.0) and a small unpacking routine
(BSD 3-clause). Those parts are not under the MIT licence: see `THIRD-PARTY-NOTICES.txt`, and pass
that file on with any copy of the programs. The steps above rebuild both programs from source, with
a changed CEdev if you like.

Please keep the Ben Chan Tech name with any copy.

Not made or endorsed by Texas Instruments. Built with the CE C toolchain (CEdev), clang and Binaryen.
