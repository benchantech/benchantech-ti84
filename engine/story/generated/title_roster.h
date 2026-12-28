/* Alder Ridge's title screen: story numbers, tile names and tile colours (RGB565). */
#define TITLE_COUNT 16
#define TITLE_COLUMNS 4
static const uint8_t title_route[TITLE_COUNT]={1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16};
static const char title_name[TITLE_COUNT][9]={"IRIS","MAYA","LENA","SOPHIE","AVERY","JUNE","NAOMI","ELLIE","DEVON","MILES","THEO","ELI","ROWAN","JAMIE","LUCAS","KAI"};
static const uint16_t title_color[TITLE_COUNT]={0xd1d3,0x3bdb,0xf604,0x4c9b,0xfbf5,0xe16a,0xfc44,0x7607,0x1597,0x9b18,0xcaa4,0xac5d,0x6e94,0xd22c,0x4bf7,0xbd26};
