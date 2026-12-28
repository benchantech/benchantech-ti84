# CE story kit

Make a story game for a TI-84 Plus CE calculator, with Claude doing the work.

1. Download this kit as one zip (you probably have it already).
2. Open a new Claude chat. Attach the zip.
3. Paste the prompt from the simulator page's **Export** tab, or write:
   "I've attached a kit for making a TI-84 Plus CE story game. Unzip it, read
   START-HERE-CLAUDE.md and follow it."
4. Answer Claude's questions. You get back one zip.
5. Try the zip in the simulator (**Load**), then send its files to the calculator.

The Claude chat must be able to run code. Nothing is installed: the kit's tools need
only Node.js, which Claude's code environment normally has.

## What is in here

| Folder | What |
|---|---|
| `START-HERE-CLAUDE.md` | Instructions for Claude |
| `docs/` | The story format, calculator setup notes, file layouts |
| `tools/` | The cartridge maker, a tool that saves the game's screens as pictures, and the self-test |
| `player/` | `STORY.8xp`, the calculator program, and the checker built from the same source |
| `games/starter` | A small complete game with no pictures, to copy |
| `games/alder-ridge` | Alder Ridge: 16 stories, 23 pictures, to play or remix (see its `ABOUT.md`) |
| `source/` | The C source of the calculator program |

## What has and has not been checked

- **The original Alder Ridge files worked on a TI-84 Plus CE on 21 Sep 2026. The ones this
  kit builds are slightly different and have not been run on a calculator.** Private project
  details were removed from the story sources before they were published. Each story file
  carries a stamp worked out from its source, so the 16 story files built here differ from
  the originals in that stamp and the file checksum, and nowhere else. The story text,
  choices and the 3 picture files are the same.
- `node tools/self-test.cjs` checks that the kit builds the files its author recorded. (It
  reports 21 files for Alder Ridge: 16 stories, 3 picture files, the index file and
  `STORY.8xp`.)
- `STORY.8xp` is built from the Alder Ridge program's source with one difference: it reads
  the title screen and file names from a small index file instead of having them compiled
  in. On a computer it plays Alder Ridge screen for screen like the Alder Ridge program,
  apart from one credit line on the title screen.
- **`STORY.8xp` itself has not been run on a calculator.** The first person to send it to
  one is testing it.

## Licences

Ben Chan Tech's code: MIT. Alder Ridge stories and pictures: CC BY 4.0, Ben Chan Tech; the
pictures were made using GPT image tools. See `LICENSE` and `LICENSE-CONTENT.md`.

`player/STORY.8xp` also contains parts of CEdev (LGPL-3.0) and a small unpacking routine (BSD
3-clause). See `THIRD-PARTY-NOTICES.txt`; the tool puts a copy in every game zip, and it should
stay with the program wherever it goes. arTIfiCE, the CE C libraries and TI Connect CE
are other people's work and are not included.
