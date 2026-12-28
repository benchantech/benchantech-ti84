/* Screen adapter: the calculator's LCD memory is a 320x240 buffer of 16-bit RGB565 pixels at a
   fixed address. Here it is the same buffer, in the module's own memory, which the page copies
   to a canvas. The engine draws into it with the same code on both targets. */
#ifndef WEB_SYS_LCD_H
#define WEB_SYS_LCD_H
#include <stdint.h>
extern uint16_t web_lcd[320 * 240];
#define lcd_Ram ((void *)web_lcd)
#endif
