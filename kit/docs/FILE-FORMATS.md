# File layouts

For the curious. You never write these by hand; `tools/` does. All numbers are little-endian.

## Calculator variable file (.8xv, .8xp)

`**TI83F*` 1A 0A 00, a 42-byte comment (zeros), a 2-byte data length, one variable entry,
and a 2-byte checksum (the sum of the entry's bytes). The entry: 0D 00, variable length,
type (15h AppVar, 06h protected program), 8-byte name, version 0, flag 80h (stored in
Archive), variable length again, then the variable: a 2-byte size and the content.

## Game index (`<story prefix>CART`), content starts `STCART1`

| Offset | Content |
|---|---|
| 0 | `STCART1\0` |
| 8 | format, 1 |
| 9 | number of stories, 1 to 16 |
| 10 | two letters: story files are `<letters><NN>S` |
| 12 | two letters: picture files are `<letters>ART<n>` |
| 16 | title, 24 bytes, zero padded |
| 40 | subtitle, 40 bytes, zero padded |
| 80 | one 12-byte entry per story: story number, a zero, RGB565 tile colour, 8-byte tile name |
| then | a zero-terminated line saying what made the file; the program does not read it |

`STORY` finds games by looking for variables that start with `STCART1`.

## Story file (`<letters><NN>S`), content starts `STIRPK2`, format 5

A 144-byte header (counts, table offsets, the story's identity hash, the hash of the story
JSON it was built from), then tables: scenes (20 bytes each), choices (52), turns (12),
cast (12), turn conditions (24), pictures (20), and the text. Text is ASCII with one-byte
colour codes in front of each change of colour. `tools/lib/pack.cjs` is the exact layout.

## Picture file (`<letters>ART<n>`), content starts `STIRART1`

A 16-byte header, a 12-byte directory entry per picture, then the pictures. Each picture
is `STIRIM3`, a 608-byte header holding its size, the hash of its source PNG and a
256-colour RGB565 palette, then one byte per pixel. A picture file is at most 60,000
bytes; the tool starts a new one when the next picture would not fit, up to 9 files.
`tools/lib/art.cjs` is the exact layout.
