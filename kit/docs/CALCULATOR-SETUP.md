# Calculator setup: what the official pages said on 28 Dec 2026

This is a record, not the source. The pages below change when TI releases a new OS.
Read them first when you can; use this file only when you cannot, and say so.

- arTIfiCE: https://yvantt.github.io/arTIfiCE
- CE C libraries: https://github.com/CE-Programming/libraries/releases/latest
- TI Connect CE: https://education.ti.com/en/products/computer-software/ti-connect-ce-sw

Which calculators: TI-84 Plus CE, TI-84 Plus CE Python, TI-84 Plus CE-T, TI-83 Premium CE
(and their Python editions).

Finding the OS version: press `2nd`, `+` (mem), `1` (About).

## 1. CE C libraries (every OS version)

The libraries page offers `clibs.8xg`, latest release v15.0. Its instruction: download
`clibs.8xg` and send it to the calculator with TI Connect CE. On ChromeOS the page warns
that TI's app does not transfer everything in the group file, and offers
`clibs_separately_in_zip.zip` to extract and send file by file instead.

## 2. arTIfiCE (OS 5.5 and newer)

Calculators on OS 5.4 or older do not need it.

The arTIfiCE page listed two versions:

**OS 5.8.4 or earlier: arTIfiCE v2.1**
1. Download `arTIfiCE_v2.1.8xp` from the page's release link and send it to the calculator.
2. Open the `prgm` menu, choose TI-Basic if asked, choose the first program (A), press
   `enter`. This opens the arTIfiCE shell, which lists programs to start.
3. `mode` leaves the shell.

**OS 5.8.5: arTIfiCE v3 (dated 21 Sep 2026)**
1. Download the v3 zip from the page; it holds `arTIfiCE.8xp` and `INEQUVAR.8xv`. The
   Inequalz app from TI must be on the calculator (press `apps` to see whether it is
   listed; the arTIfiCE page links to TI's page for it).
2. Archive or back up anything important, then do a RAM reset (from the mem menu, or the
   page's alternative: hold the RESET button on the back for 3 to 4 seconds).
3. Send `arTIfiCE.8xp` only, to RAM. Do not send `INEQUVAR.8xv` yet.
4. Open the Inequalz app from `apps`, dismiss its first screen, and stay on the Y= screen.
5. Send `INEQUVAR.8xv`. The calculator installs an app called AsmHook2 and restarts.
6. Open the apps menu and start AsmHook2 once. After that, programs like `STORY` start
   from the `prgm` menu. After a RAM reset, start AsmHook2 again.
7. If Inequalz reports conflicting apps, choose option 2, then start AsmHook2 again.

The page's own cautions: it is not affiliated with TI; use is at your own risk; back up
before a RAM reset; it is not present in exam mode (Press-to-Test), and has to be set up
again afterwards; to remove it, delete the arTIfiCE variables from the memory menu.

The page states no licence, which is why the launcher is not included in this kit.

## 3. The game

Do the launcher first, then the libraries, then the game: a RAM reset during launcher
setup clears whatever is in RAM. The game's files, `STORY.8xp` included, are marked to be
stored in Archive memory, which a RAM reset leaves alone.

Send `STORY.8xp` and every `.8xv` file of the game with TI Connect CE. Start `STORY` the
way the arTIfiCE page describes for the OS version (from the arTIfiCE shell with v2.1;
from the `prgm` menu once AsmHook2 is on with v3).

Keys: arrows move, `enter` opens and goes on, `1` to `9` pick a choice, `clear` goes back
and then quits.

With one game on the calculator, `STORY` opens straight onto its title screen. With
several, it lists them first.

## 4. Removing things

This part is general calculator use, not from the pages above. `2nd`, `+` (mem), then
`2` (Mem Management/Delete) lists what is stored, by kind. Move to an item and press
`del` to delete it.

- The game: under AppVars, the game's files (the names in the zip, without `.8xv`); under
  Programs, `STORY`. Removing `STORY` removes the player for every game.
- The libraries: under AppVars, the entries `clibs.8xg` added (for example `LibLoad`,
  `FILEIOC`, `KEYPADC`). Other programs may use them.
- arTIfiCE: as its page says, its variables in the same menu; with v3 also the AsmHook2
  app, under Apps.
