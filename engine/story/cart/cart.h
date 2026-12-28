/* Cartridge build of the Story engine (STORY_CART). The Alder Ridge program has its title, its
   16 story tiles and its file names compiled in. This build reads them from a small index file
   instead, so one program plays any story game.

   A game's index is an AppVar that starts with "STCART1":
     0   "STCART1\0"
     8   u8  format (1)
     9   u8  story count, 1..16
     10  two letters: story files are named <letters><NN>S
     12  two letters: picture files are named <letters>ART<n>
     14  2 reserved bytes
     16  title, 24 bytes, zero padded
     40  subtitle, 40 bytes, zero padded
     80  one 12-byte entry per story: u8 story number NN, u8 reserved, u16 tile colour (RGB565),
         name, 8 bytes, zero padded
     then a zero-terminated line saying what made the file (the program does not read it) */
#ifndef STORY_CART_H
#define STORY_CART_H
#define TITLE_MAX 16
#define TITLE_COLUMNS 4
#define CART_MAX 8
#define CART_HEADER 80
#define CART_ENTRY 12
#define CART_CREDIT "MADE WITH BEN CHAN TECH CE SIM"
static uint8_t title_count, title_rows;
#define TITLE_COUNT title_count
#define TITLE_ROWS title_rows
static uint8_t title_route[TITLE_MAX];
static char title_name[TITLE_MAX][9];
static uint16_t title_color[TITLE_MAX];
static char cart_title[25], cart_subtitle[41];
#define STORY_TITLE cart_title
#define STORY_SUBTITLE cart_subtitle
/* Every index found on the calculator, sorted by name so the list is the same everywhere. */
static char cart_var[CART_MAX][9], cart_label[CART_MAX][25];
static uint8_t cart_count;
static uint8_t cart_buf[CART_HEADER];
#endif
