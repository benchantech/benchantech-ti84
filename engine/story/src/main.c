#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <fileioc.h>
#include <keypadc.h>
#include <sys/lcd.h>
#include "storyteller_kernel.h"
/* Two builds share this file. The Alder Ridge program (ALDER) has its title screen compiled
   in. The cartridge build (STORY_CART) reads the same things from a game's index file. */
#ifdef STORY_CART
#include "cart.h"
#else
#include "title_roster.h"
#define STORY_TITLE "ALDER RIDGE"
#define STORY_SUBTITLE "WEEK 1 - CHOOSE A STORY"
#endif

#define SW 320
#define SH 240
#define MAX_SCENES 48
#define MAX_CHOICES 40
#define MAX_TURNS 128
#define TEXT_BUF 512
#define IMAGE_HEADER 608
#define TEXT_COLUMNS 50
#define MAX_LAYOUT_LINES 24
#define MAX_TEXT_PAGES 12
#define TEXT_TOP 101
#define TEXT_BOTTOM 216
#define LINE_HEIGHT 12
#define PARAGRAPH_GAP 4
#define RGB565(r,g,b) (uint16_t)((((uint16_t)(r)&0xF8u)<<8)|(((uint16_t)(g)&0xFCu)<<3)|((uint16_t)(b)>>3))
#define BLACK RGB565(0,0,0)
#define BG RGB565(16,12,16)
#define WHITE RGB565(239,239,239)
#define FRAME RGB565(181,198,206)
#define LOW RGB565(82,97,107)
#define YELLOW RGB565(255,220,64)
#define RED RGB565(255,107,107)
#define CYAN RGB565(111,211,255)
#define EMPHASIS RGB565(126,231,135)

#define STYLE_NORMAL 1
#define STYLE_SPEAKER 2
#define STYLE_CHARACTER 3
#define STYLE_TERM 4
#define STYLE_DANGER 5
#define STYLE_EMPHASIS 6
#define CAST_STYLE_BASE 14
#define MAX_CAST 17
#define MAX_PACK_IMAGES 24
#define MAX_ART_FILES 9
#define MAX_PREDICATES 16
#define MAX_SCENE_TURNS 16
/* Title screen geometry. */
#ifndef TITLE_ROWS
#define TITLE_ROWS 4
#endif
#define TITLE_GRID_TOP 48
#define TITLE_CELL_W 80
#define TITLE_CELL_H 44
#define TITLE_TILE_X 6
#define TITLE_TILE_Y 5
#define TITLE_TILE_W 68
#define TITLE_TILE_H 34
#define TITLE_FRAME_X 2
#define TITLE_FRAME_Y 1
#define TITLE_FRAME_T 2
#define TITLE_FOOTER_Y 228
#define TITLE_FOOTER "ARROWS MOVE  ENTER PLAY  CLEAR QUIT"
enum { PACK_OK, PACK_MISSING, PACK_BAD };

typedef struct { uint16_t first_turn; uint8_t turn_count, background; uint32_t ending_off; uint16_t ending_len; } UiScene;
typedef struct { uint32_t text_off; uint16_t text_len; } UiChoice;
typedef struct { uint32_t text_off; uint16_t text_len; uint8_t left, right, background, predicate; } UiTurn;
typedef struct { char text[TEXT_COLUMNS+1]; uint8_t style[TEXT_COLUMNS]; uint8_t length; bool paragraph_start; } LayoutLine;
typedef struct { LayoutLine lines[MAX_LAYOUT_LINES]; uint8_t line_count, page_count, page_start[MAX_TEXT_PAGES], page_end[MAX_TEXT_PAGES]; } TextLayout;

static storyteller_scene_def_t scenes[MAX_SCENES];
static storyteller_choice_def_t choices[MAX_CHOICES];
static UiScene ui_scenes[MAX_SCENES];
static UiChoice ui_choices[MAX_CHOICES];
static UiTurn ui_turns[MAX_TURNS];
static storyteller_pack_t pack;
static storyteller_state_t state;
static uint32_t string_base;
static uint8_t story_handle;
static char text_buf[TEXT_BUF];
/* Horizontal source column for each destination column, computed once per scaled image draw. */
static uint8_t col_map[160];
static uint16_t palette[256];
static uint8_t rendered_background=255,rendered_left=255,rendered_right=255;
static uint8_t cast_count,cast_image[MAX_CAST],image_count;
/* Bank names for the open pack, derived from the route number. */
static char story_name[6]="AR00S";
/* Shared art (pack format 5): each story image maps to an image inside an ALARTn file, checked
   against the first 8 bytes of its source PNG's SHA-256 before every use. */
static char art_name[7]="ALART0";
static uint8_t img_file[MAX_PACK_IMAGES],img_global[MAX_PACK_IMAGES],img_sha[MAX_PACK_IMAGES][8];
static uint32_t img_off[MAX_PACK_IMAGES],img_len[MAX_PACK_IMAGES];
static uint16_t cast_color[MAX_CAST];
/* Turn visibility predicates (pack format 4) and the current scene's visible turns. Facts only
   change when a choice is applied, so the view is rebuilt when the scene or facts change. */
static uint8_t pred_count;
static uint64_t pred_all[MAX_PREDICATES],pred_any[MAX_PREDICATES],pred_none[MAX_PREDICATES];
static UiScene scene_view;
static uint8_t visible_turn[MAX_SCENE_TURNS];
static uint16_t view_scene;
static uint64_t view_facts;
static char cast_badge[MAX_CAST][9];
/* CE C stack is ~4 KB; the 2.5 KB layout must never live on it. */
static TextLayout layout_scratch;
static volatile uint16_t *const fb=(volatile uint16_t *)lcd_Ram;
extern const uint8_t font5x7[(91-32)*7];

static uint16_t rd16(const uint8_t *p){return (uint16_t)(p[0]|((uint16_t)p[1]<<8));}
static int16_t rdi16(const uint8_t *p){return (int16_t)rd16(p);}
static uint32_t rd32(const uint8_t *p){return (uint32_t)p[0]|((uint32_t)p[1]<<8)|((uint32_t)p[2]<<16)|((uint32_t)p[3]<<24);}
static uint64_t rd64(const uint8_t *p){uint64_t v=0;uint8_t i;for(i=0;i<8;i++)v|=(uint64_t)p[i]<<(8*i);return v;}
static bool read_at(uint8_t h,uint32_t off,void *dst,size_t n){return ti_Seek((int)off,SEEK_SET,h)!=EOF&&ti_Read(dst,1,n,h)==n;}
static void px(int x,int y,uint16_t c){if((unsigned)x<SW&&(unsigned)y<SH)fb[y*SW+x]=c;}
static void rect(int x,int y,int w,int h,uint16_t c){int yy;for(yy=0;yy<h;yy++){volatile uint16_t *p=fb+(y+yy)*SW+x;int xx;for(xx=0;xx<w;xx++)p[xx]=c;}}
static const uint8_t *glyph(char c){unsigned v=(unsigned char)c;if(v>='a'&&v<='z')v-=32;if(v<32||v>90)v=' ';return font5x7+(v-32)*7;}
static void chr(char c,int x,int y,uint16_t color){const uint8_t *g=glyph(c);int r,k;for(r=0;r<7;r++)for(k=0;k<5;k++)if(g[r]&(1u<<(4-k)))px(x+k,y+r,color);}
static void txt(const char *s,int x,int y,uint16_t color){while(*s){chr(*s++,x,y,color);x+=6;}}
static void panel(int x){rect(x,0,80,80,BLACK);rect(x+1,1,78,78,FRAME);rect(x+3,3,74,74,BG);}
static void narrative(void){rect(0,80,320,160,BLACK);rect(1,81,318,158,FRAME);rect(3,83,314,154,BG);}

static void set_pack_prefix(uint8_t route){story_name[2]=(char)('0'+route/10);story_name[3]=(char)('0'+route%10);}
/* Why the last pack open failed, shown on the title as BANK ERROR <code> [file] [#image]:
   S1..S16 story-file checks in load order, K<n> kernel validation result, I0..I4 image checks. */
static char bank_error[24];
static void set_bank_error(char kind,uint8_t code,const char *file,uint8_t image){char *o=bank_error;*o++=kind;if(code>=10)*o++=(char)('0'+code/10);*o++=(char)('0'+code%10);if(file){*o++=' ';while(*file)*o++=*file++;}if(image){*o++=' ';*o++='#';if(image>=10)*o++=(char)('0'+image/10);*o++=(char)('0'+image%10);}*o='\0';}
/* Returns the validated image (608-byte header + 8bpp pixels) read in place from its archived
   art file via ti_GetDataPtr, with no copy into RAM. Read-only: writing through
   an archived pointer resets the calculator. The caller closes *handle. */
static const uint8_t *image_ptr(uint8_t id,uint8_t *handle){uint8_t h,i;const uint8_t *p;uint16_t w,hh;if(!id||id>image_count)return NULL;i=(uint8_t)(id-1);art_name[5]=(char)('0'+img_file[i]);h=ti_Open(art_name,"r");if(!h){set_bank_error('I',0,art_name,id);return NULL;}p=(const uint8_t *)ti_GetDataPtr(h);if(!p||img_off[i]+img_len[i]>ti_GetSize(h)){set_bank_error('I',1,art_name,id);ti_Close(h);return NULL;}p+=img_off[i];w=rd16(p+20);hh=rd16(p+22);if(memcmp(p,"STIRIM3",7)!=0||p[18]!=img_global[i]){set_bank_error('I',2,art_name,id);ti_Close(h);return NULL;}if(memcmp(p+28,img_sha[i],8)!=0){set_bank_error('I',3,art_name,id);ti_Close(h);return NULL;}if(!w||!hh||w>sizeof(col_map)||(uint32_t)IMAGE_HEADER+(uint32_t)w*hh!=img_len[i]){set_bank_error('I',4,art_name,id);ti_Close(h);return NULL;}*handle=h;return p;}
/* Draws row by row straight into the LCD: no per-row file seeks and no per-pixel division.
   1:1 images (backgrounds) copy through the palette; scaled images (portraits) use col_map. */
static bool draw_image(uint8_t id,int x0,int y0,int dw,int dh){uint8_t h;uint16_t w,hh,x;int y;const uint8_t *p=image_ptr(id,&h),*pixels;if(!p)return false;if(dw>(int)sizeof(col_map)||x0<0||y0<0||x0+dw>SW||y0+dh>SH){ti_Close(h);return false;}w=rd16(p+20);hh=rd16(p+22);for(x=0;x<256;x++)palette[x]=rd16(p+92+x*2);pixels=p+IMAGE_HEADER;if(dw==(int)w&&dh==(int)hh){for(y=0;y<dh;y++){const uint8_t *src=pixels+(uint32_t)y*w;volatile uint16_t *dst=fb+(y0+y)*SW+x0;for(x=0;x<w;x++)dst[x]=palette[src[x]];}}else{for(x=0;x<(uint16_t)dw;x++)col_map[x]=(uint8_t)(((uint32_t)(2*x+1)*w)/(2u*(uint16_t)dw));for(y=0;y<dh;y++){const uint8_t *src=pixels+(uint32_t)(((uint32_t)(2*y+1)*hh)/(2u*(uint16_t)dh))*w;volatile uint16_t *dst=fb+(y0+y)*SW+x0;for(x=0;x<(uint16_t)dw;x++)dst[x]=palette[src[col_map[x]]];}}ti_Close(h);return true;}
static int8_t cast_for_image(uint8_t id){uint8_t i;for(i=0;i<cast_count;i++)if(cast_image[i]==id)return (int8_t)i;return -1;}
static void draw_badge(int x,uint8_t id){int8_t c=cast_for_image(id);if(c<0)return;rect(x+3,65,74,12,BLACK);txt(cast_badge[c],x+7,67,cast_color[c]);}

static bool load_pack_banks(void);
static bool load_pack(void){if(load_pack_banks())return true;if(story_handle)ti_Close(story_handle);story_handle=0;return false;}
static bool load_pack_banks(void){uint8_t h[144],b[56];uint16_t i;story_handle=ti_Open(story_name,"r");if(!story_handle||ti_Read(h,1,sizeof(h),story_handle)!=sizeof(h)||memcmp(h,"STIRPK2",7)!=0){set_bank_error('S',1,story_name,0);return false;}/* h+8 is the bank file format (3); the kernel checks its own pack schema, which the bank does not carry. */if(rd16(h+8)!=5||h[33]>MAX_PACK_IMAGES||h[35]>MAX_PREDICATES||h[34]==0||h[34]>MAX_CAST||rd16(h+10)!=STORYTELLER_KERNEL_CONTRACT_VERSION||rd16(h+26)>MAX_SCENES||rd16(h+28)>MAX_CHOICES||rd16(h+30)>MAX_TURNS){set_bank_error('S',2,story_name,0);return false;}image_count=h[33];for(i=0;i<image_count;i++){if(!read_at(story_handle,rd32(h+128)+(uint32_t)i*20,b,20)||b[1]<1||b[1]>MAX_ART_FILES){set_bank_error('S',3,story_name,0);return false;}img_global[i]=b[0];img_file[i]=b[1];img_off[i]=rd32(b+4);img_len[i]=rd32(b+8);memcpy(img_sha[i],b+12,8);}pack.schema_version=STORYTELLER_PACK_SCHEMA_VERSION;pack.kernel_contract_version=rd16(h+10);pack.pack_version=rd32(h+12);pack.pack_id=rd64(h+16);pack.start_scene_id=rd16(h+24);pack.scene_count=rd16(h+26);pack.choice_count=rd16(h+28);string_base=rd32(h+48);for(i=0;i<pack.scene_count;i++){if(!read_at(story_handle,rd32(h+36)+(uint32_t)i*20,b,20)){set_bank_error('S',4,story_name,0);return false;}scenes[i].id=rd16(b);scenes[i].first_choice_index=rd16(b+2);scenes[i].choice_count=b[4];scenes[i].terminal=b[5];scenes[i].next_scene_id=rd16(b+6);ui_scenes[i].first_turn=rd16(b+8);ui_scenes[i].turn_count=b[10];if(b[10]>MAX_SCENE_TURNS){set_bank_error('S',5,story_name,0);return false;}ui_scenes[i].background=b[11];ui_scenes[i].ending_off=rd32(b+12);ui_scenes[i].ending_len=rd16(b+16);}for(i=0;i<pack.choice_count;i++){if(!read_at(story_handle,rd32(h+40)+(uint32_t)i*52,b,52)){set_bank_error('S',6,story_name,0);return false;}choices[i].id=rd16(b);choices[i].next_scene_id=rd16(b+2);choices[i].require_all_facts=rd64(b+4);choices[i].require_any_facts=rd64(b+12);choices[i].forbid_any_facts=rd64(b+20);choices[i].set_facts=rd64(b+28);choices[i].clear_facts=rd64(b+36);choices[i].relationship_delta=rdi16(b+44);ui_choices[i].text_off=rd32(b+46);ui_choices[i].text_len=rd16(b+50);}for(i=0;i<rd16(h+30);i++){if(!read_at(story_handle,rd32(h+44)+(uint32_t)i*12,b,12)){set_bank_error('S',7,story_name,0);return false;}ui_turns[i].text_off=rd32(b);ui_turns[i].text_len=rd16(b+4);ui_turns[i].left=b[6];ui_turns[i].right=b[7];ui_turns[i].background=b[8];ui_turns[i].predicate=b[9];if(b[6]>h[33]||b[7]>h[33]||b[8]>h[33]||b[9]>h[35]){set_bank_error('S',8,story_name,0);return false;}}pred_count=h[35];for(i=0;i<pred_count;i++){if(!read_at(story_handle,rd32(h+124)+(uint32_t)i*24,b,24)){set_bank_error('S',9,story_name,0);return false;}pred_all[i]=rd64(b);pred_any[i]=rd64(b+8);pred_none[i]=rd64(b+16);}cast_count=h[34];for(i=0;i<cast_count;i++){if(!read_at(story_handle,rd32(h+120)+(uint32_t)i*12,b,12)){set_bank_error('S',10,story_name,0);return false;}cast_color[i]=rd16(b);cast_image[i]=b[2];if(b[2]>image_count){set_bank_error('S',11,story_name,0);return false;}memcpy(cast_badge[i],b+4,8);cast_badge[i][8]='\0';}pack.scenes=scenes;pack.choices=choices;{storyteller_result_t r=storyteller_validate_pack(&pack);if(r!=STORYTELLER_OK){set_bank_error('K',(uint8_t)r,story_name,0);return false;}return true;}}
/* Every image the story uses must exist in its art file and match its asset hash before play. */
static bool validate_images(void){uint8_t i,h;for(i=1;i<=image_count;i++){if(!image_ptr(i,&h))return false;ti_Close(h);}return true;}
static bool turn_visible(const UiTurn *t){uint8_t p=t->predicate;if(!p)return true;p--;if((state.facts&pred_all[p])!=pred_all[p])return false;if(pred_any[p]&&(state.facts&pred_any[p])==0)return false;return (state.facts&pred_none[p])==0;}
/* The current scene with only its visible turns: turn indexes below are visible-turn positions. */
static UiScene *current_ui(void){const UiScene *base;uint8_t k,n=0;if(state.current_scene_id==0||state.current_scene_id>pack.scene_count)return NULL;if(view_scene!=state.current_scene_id||view_facts!=state.facts){base=&ui_scenes[state.current_scene_id-1];scene_view=*base;for(k=0;k<base->turn_count;k++)if(turn_visible(&ui_turns[base->first_turn+k]))visible_turn[n++]=k;scene_view.turn_count=n;view_scene=state.current_scene_id;view_facts=state.facts;}return &scene_view;}
static bool load_text(uint32_t off,uint16_t len){if(len>=TEXT_BUF)return false;if(!read_at(story_handle,string_base+off,text_buf,len))return false;text_buf[len]='\0';return true;}
static uint8_t authored_choice_index(uint8_t visible){uint8_t k,v=0;const storyteller_scene_def_t *s=&scenes[state.current_scene_id-1];for(k=0;k<s->choice_count;k++){const storyteller_choice_def_t *c=&choices[s->first_choice_index+k];if((state.facts&c->require_all_facts)!=c->require_all_facts||(c->require_any_facts&&(state.facts&c->require_any_facts)==0)||(state.facts&c->forbid_any_facts))continue;if(++v==visible)return (uint8_t)(s->first_choice_index+k);}return 255;}
static bool is_style(unsigned char c){return (c>=STYLE_NORMAL&&c<=STYLE_EMPHASIS)||(c>=CAST_STYLE_BASE&&c<CAST_STYLE_BASE+cast_count);}
static void clear_layout_line(LayoutLine *line){memset(line,0,sizeof(*line));}
static bool commit_layout_line(TextLayout *layout,LayoutLine *line){if(!line->length)return true;if(layout->line_count>=MAX_LAYOUT_LINES)return false;line->text[line->length]='\0';layout->lines[layout->line_count++]=*line;clear_layout_line(line);return true;}
static bool append_layout_word(TextLayout *layout,LayoutLine *line,const char *word,const uint8_t *styles,uint8_t length,bool space,bool *paragraph){uint8_t i;if(line->length&&(uint8_t)(line->length+(space?1:0)+length)>TEXT_COLUMNS){if(!commit_layout_line(layout,line))return false;space=false;}if(!line->length){line->paragraph_start=*paragraph;*paragraph=false;}if(space&&line->length){line->text[line->length]=' ';line->style[line->length++]=styles[0];}for(i=0;i<length;i++){if(line->length>=TEXT_COLUMNS){if(!commit_layout_line(layout,line))return false;if(!line->length){line->paragraph_start=*paragraph;*paragraph=false;}}line->text[line->length]=word[i];line->style[line->length++]=styles[i];}return true;}
static bool build_text_layout(const char *source,TextLayout *layout){LayoutLine line;char word[TEXT_COLUMNS];uint8_t word_style[TEXT_COLUMNS],word_length=0,style=STYLE_NORMAL;bool pending_space=false,paragraph=true;const unsigned char *p=(const unsigned char *)source;memset(layout,0,sizeof(*layout));clear_layout_line(&line);while(*p){if(is_style(*p)){style=*p++;continue;}if(*p=='\n'){if(word_length&&!append_layout_word(layout,&line,word,word_style,word_length,pending_space,&paragraph))return false;word_length=0;pending_space=false;if(!commit_layout_line(layout,&line))return false;paragraph=true;p++;continue;}if(*p==' '||*p=='\t'){if(word_length&&!append_layout_word(layout,&line,word,word_style,word_length,pending_space,&paragraph))return false;word_length=0;pending_space=line.length>0;p++;continue;}word[word_length]=(char)*p++;word_style[word_length++]=style;if(word_length==TEXT_COLUMNS){if(!append_layout_word(layout,&line,word,word_style,word_length,pending_space,&paragraph))return false;word_length=0;pending_space=false;}}if(word_length&&!append_layout_word(layout,&line,word,word_style,word_length,pending_space,&paragraph))return false;if(!commit_layout_line(layout,&line))return false;{uint8_t at=0;while(at<layout->line_count){uint8_t start=at;int y=TEXT_TOP;layout->page_start[layout->page_count]=start;while(at<layout->line_count){uint8_t paragraph_lines=1,j;int gap=(at>start&&layout->lines[at].paragraph_start)?PARAGRAPH_GAP:0;if(layout->lines[at].paragraph_start&&at>start){for(j=(uint8_t)(at+1);j<layout->line_count&&!layout->lines[j].paragraph_start;j++)paragraph_lines++;if(y+gap+6+(paragraph_lines-1)*LINE_HEIGHT>TEXT_BOTTOM&&6+(paragraph_lines-1)*LINE_HEIGHT<=TEXT_BOTTOM-TEXT_TOP)break;}if(y+gap+6>TEXT_BOTTOM)break;y+=gap+LINE_HEIGHT;at++;}if(at==start)at++;layout->page_end[layout->page_count]=at;layout->page_count++;if(layout->page_count>=MAX_TEXT_PAGES&&at<layout->line_count)return false;}}if(!layout->page_count){layout->page_count=1;layout->page_start[0]=layout->page_end[0]=0;}return true;}
/* Choice text carries the same zero-width style codes as prose; codes never count as columns. */
static uint8_t wrap_choice(const char *s,char lines[2][47],uint8_t styles[2][46]){const unsigned char *p=(const unsigned char *)s;uint8_t n=0,col=0,style=STYLE_NORMAL;memset(lines,0,94);memset(styles,STYLE_NORMAL,92);while(*p&&n<2){const unsigned char *q;uint8_t len=0;while(*p==' '||is_style(*p)){if(*p!=' ')style=*p;p++;}if(!*p)break;q=p;while(*q&&*q!=' '&&len<46){if(!is_style(*q))len++;q++;}if(col&&col+1+len>46){n++;col=0;if(n>=2)break;}if(col){lines[n][col]=' ';styles[n][col++]=style;}while(p<q&&col<46){if(is_style(*p))style=*p;else{lines[n][col]=(char)*p;styles[n][col++]=style;}p++;}}return (uint8_t)(n+(col?1:0));}
static uint16_t style_color(uint8_t style){if(style>=CAST_STYLE_BASE&&style<CAST_STYLE_BASE+cast_count)return cast_color[style-CAST_STYLE_BASE];switch(style){case STYLE_SPEAKER:return YELLOW;case STYLE_CHARACTER:return CYAN;case STYLE_TERM:return YELLOW;case STYLE_DANGER:return RED;case STYLE_EMPHASIS:return EMPHASIS;default:return WHITE;}}
static void draw_layout_page(const TextLayout *layout,uint8_t page){uint8_t i;int y=TEXT_TOP;if(page>=layout->page_count)page=(uint8_t)(layout->page_count-1);for(i=layout->page_start[page];i<layout->page_end[page];i++){uint8_t c;if(i>layout->page_start[page]&&layout->lines[i].paragraph_start)y+=PARAGRAPH_GAP;for(c=0;c<layout->lines[i].length;c++)chr(layout->lines[i].text[c],8+c*6,y,style_color(layout->lines[i].style[c]));y+=LINE_HEIGHT;}}
static void draw_background(uint8_t id){rect(80,0,160,80,BLACK);if(id)draw_image(id,80,0,160,80);rect(80,0,160,1,FRAME);rect(80,79,160,1,LOW);}
static void draw_portrait(int x,uint8_t id){panel(x);if(id){draw_image(id,x+3,3,74,74);draw_badge(x,id);}}
static void sync_top(UiScene *u,uint8_t turn){uint8_t left=0,right=0,background=u->background;if(u->turn_count){UiTurn *t=&ui_turns[u->first_turn+visible_turn[turn<u->turn_count?turn:(uint8_t)(u->turn_count-1)]];left=t->left;right=t->right;if(t->background)background=t->background;}if(rendered_background!=background){draw_background(background);rendered_background=background;}if(rendered_left!=left){draw_portrait(0,left);rendered_left=left;}if(rendered_right!=right){draw_portrait(240,right);rendered_right=right;}}
static bool choice_row(uint8_t visible,int *row,uint8_t *height,char lines[2][47],uint8_t styles[2][46]){uint8_t i;*row=107;for(i=1;i<=visible;i++){uint8_t ai=authored_choice_index(i),n;if(ai==255||!load_text(ui_choices[ai].text_off,ui_choices[ai].text_len))return false;n=wrap_choice(text_buf,lines,styles);*height=(uint8_t)(n>1?21:13);if(i==visible)return true;*row+=*height;}return false;}
static void styled_txt(const char *s,const uint8_t *styles,int x,int y){uint8_t i;for(i=0;s[i];i++)chr(s[i],x+i*6,y,style_color(styles[i]));}
static void draw_choice_row(uint8_t visible,bool selected){char lines[2][47];uint8_t styles[2][46];int row;uint8_t height;if(!choice_row(visible,&row,&height,lines,styles))return;/* Selection is a yellow frame, not a fill, so colored names keep their contrast on the panel. */rect(6,row-2,308,height,BG);if(selected){rect(6,row-2,308,1,YELLOW);rect(6,row-3+height,308,1,YELLOW);rect(6,row-2,1,height,YELLOW);rect(313,row-2,1,height,YELLOW);}chr((char)('0'+visible),10,row,WHITE);txt(".",16,row,WHITE);styled_txt(lines[0],styles[0],28,row);if(height>13)styled_txt(lines[1],styles[1],28,row+8);}
static void redraw_choice_cursor(uint8_t old_selected,uint8_t new_selected){if(old_selected==new_selected)return;draw_choice_row((uint8_t)(old_selected+1),false);draw_choice_row((uint8_t)(new_selected+1),true);}
static void draw_choice_screen(uint8_t count,uint8_t selected){uint8_t i;txt("CHOOSE",8,96,YELLOW);for(i=1;i<=count;i++)draw_choice_row(i,i-1==selected);txt("1-9 OR UP/DOWN+ENTER",8,220,FRAME);}
static void render(uint8_t turn,uint8_t page,uint8_t selected){UiScene *u=current_ui();uint8_t count=0;if(!u)return;sync_top(u,turn);narrative();if(state.terminal){if(load_text(u->ending_off,u->ending_len)){txt("ENDING",8,TEXT_TOP,YELLOW);txt(text_buf,8,117,WHITE);}txt("ENTER TITLE SCREEN",8,220,FRAME);return;}if(turn<u->turn_count){TextLayout *layout=&layout_scratch;if(!load_text(ui_turns[u->first_turn+visible_turn[turn]].text_off,ui_turns[u->first_turn+visible_turn[turn]].text_len)||!build_text_layout(text_buf,layout)){txt("TEXT LAYOUT ERROR",8,TEXT_TOP,RED);return;}draw_layout_page(layout,page);txt(page+1<layout->page_count?"ENTER MORE   CLEAR MENU":"ENTER NEXT   CLEAR MENU",8,220,FRAME);return;}storyteller_visible_choice_count(&pack,&state,&count);draw_choice_screen(count,selected);}
static uint8_t pages_for(uint8_t turn){UiScene *u=current_ui();if(!u||turn>=u->turn_count||!load_text(ui_turns[u->first_turn+visible_turn[turn]].text_off,ui_turns[u->first_turn+visible_turn[turn]].text_len)||!build_text_layout(text_buf,&layout_scratch))return 1;return layout_scratch.page_count;}
static uint16_t number_mask(void){uint16_t m=0;if(kb_Data[3]&kb_1)m|=1;if(kb_Data[4]&kb_2)m|=2;if(kb_Data[5]&kb_3)m|=4;if(kb_Data[3]&kb_4)m|=8;if(kb_Data[4]&kb_5)m|=16;if(kb_Data[5]&kb_6)m|=32;if(kb_Data[3]&kb_7)m|=64;if(kb_Data[4]&kb_8)m|=128;if(kb_Data[5]&kb_9)m|=256;return m;}
static uint8_t first_number(uint16_t m){uint8_t n;for(n=1;n<=9;n++)if(m&(1u<<(n-1)))return n;return 0;}
/* Switching stories must not leak: every pack open starts from closed handles, zeroed state, and invalidated draw caches. */
static void close_pack(void){if(story_handle)ti_Close(story_handle);story_handle=0;cast_count=0;image_count=0;rendered_background=rendered_left=rendered_right=255;pred_count=0;view_scene=0;view_facts=0;memset(&state,0,sizeof(state));memset(&pack,0,sizeof(pack));}
static uint8_t open_pack(uint8_t route){uint8_t probe;close_pack();bank_error[0]='\0';set_pack_prefix(route);probe=ti_Open(story_name,"r");if(!probe)return PACK_MISSING;ti_Close(probe);if(!load_pack()||!validate_images()||storyteller_state_init(&pack,&state)!=STORYTELLER_OK){close_pack();return PACK_BAD;}return PACK_OK;}
static void center_txt(const char *s,int y,uint16_t color){txt(s,(SW-(int)strlen(s)*6)/2,y,color);}
static void title_frame(uint8_t i,uint16_t color){int x=(i%TITLE_COLUMNS)*TITLE_CELL_W+TITLE_FRAME_X,y=TITLE_GRID_TOP+(i/TITLE_COLUMNS)*TITLE_CELL_H+TITLE_FRAME_Y,w=TITLE_CELL_W-2*TITLE_FRAME_X,h=TITLE_CELL_H-2*TITLE_FRAME_Y;rect(x,y,w,TITLE_FRAME_T,color);rect(x,y+h-TITLE_FRAME_T,w,TITLE_FRAME_T,color);rect(x,y,TITLE_FRAME_T,h,color);rect(x+w-TITLE_FRAME_T,y,TITLE_FRAME_T,h,color);}
static void title_footer(const char *s,uint16_t color){rect(0,TITLE_FOOTER_Y-2,SW,11,BG);center_txt(s,TITLE_FOOTER_Y,color);}
static void draw_title(uint8_t selected){uint8_t i;rect(0,0,SW,SH,BG);center_txt(STORY_TITLE,12,WHITE);center_txt(STORY_SUBTITLE,28,FRAME);
#ifdef STORY_CART
center_txt(CART_CREDIT,2,LOW);
#endif
for(i=0;i<TITLE_COUNT;i++){int x=(i%TITLE_COLUMNS)*TITLE_CELL_W+TITLE_TILE_X,y=TITLE_GRID_TOP+(i/TITLE_COLUMNS)*TITLE_CELL_H+TITLE_TILE_Y;rect(x,y,TITLE_TILE_W,TITLE_TILE_H,BLACK);txt(title_name[i],x+(TITLE_TILE_W-((int)strlen(title_name[i])*6-1))/2,y+(TITLE_TILE_H-7)/2,title_color[i]);}title_frame(selected,YELLOW);title_footer(TITLE_FOOTER,FRAME);}
/* Returns false on Clear (quit). On Enter, opens the selected pack; a missing or bad pack keeps the title up. Cursor moves repaint only the two highlight frames. */
static bool title_screen(uint8_t *selected){bool left0=true,right0=true,up0=true,down0=true,enter0=true,clear0=true,message=false;draw_title(*selected);for(;;){bool left,right,up,down,enter,clear;uint8_t col=(uint8_t)(*selected%TITLE_COLUMNS),row=(uint8_t)(*selected/TITLE_COLUMNS),next=*selected;kb_Scan();left=(kb_Data[7]&kb_Left)!=0;right=(kb_Data[7]&kb_Right)!=0;up=(kb_Data[7]&kb_Up)!=0;down=(kb_Data[7]&kb_Down)!=0;enter=(kb_Data[6]&kb_Enter)!=0;clear=(kb_Data[6]&kb_Clear)!=0;if(clear&&!clear0)return false;if(left&&!left0)next=(uint8_t)(row*TITLE_COLUMNS+(col+TITLE_COLUMNS-1)%TITLE_COLUMNS);else if(right&&!right0)next=(uint8_t)(row*TITLE_COLUMNS+(col+1)%TITLE_COLUMNS);else if(up&&!up0)next=(uint8_t)(((row+TITLE_ROWS-1)%TITLE_ROWS)*TITLE_COLUMNS+col);else if(down&&!down0)next=(uint8_t)(((row+1)%TITLE_ROWS)*TITLE_COLUMNS+col);
#ifdef STORY_CART
/* Fewer than 16 stories leave the last row short: land on a tile that exists. */
if(next>=TITLE_COUNT){if(left&&!left0)next=(uint8_t)(TITLE_COUNT-1);else if(right&&!right0)next=(uint8_t)(row*TITLE_COLUMNS);else if(up&&!up0)next=(uint8_t)(next-TITLE_COLUMNS);else next=col;}
#endif
if(next!=*selected){title_frame(*selected,BG);*selected=next;title_frame(*selected,YELLOW);if(message){title_footer(TITLE_FOOTER,FRAME);message=false;}}else if(enter&&!enter0){uint8_t status=open_pack(title_route[*selected]);if(status==PACK_OK)return true;if(status==PACK_MISSING)title_footer("NOT INSTALLED",RED);else{char msg[40]="BANK ERROR ";strcat(msg,bank_error);title_footer(msg,RED);}message=true;}left0=left;right0=right;up0=up;down0=down;enter0=enter;clear0=clear;}}
/* Plays the open pack until Clear or Enter on an ending; both return to the title screen. Keys held from the previous screen must be released first. */
static void play(void){uint8_t turn=0,page=0,selected=0,count=0;bool up0=true,down0=true,enter0=true,clear0=true;uint16_t nums0=0x1FF;render(turn,page,selected);for(;;){bool up,down,enter,clear;uint16_t nums;uint8_t num;UiScene *u;kb_Scan();clear=(kb_Data[6]&kb_Clear)!=0;if(clear&&!clear0)return;up=(kb_Data[7]&kb_Up)!=0;down=(kb_Data[7]&kb_Down)!=0;enter=(kb_Data[6]&kb_Enter)!=0;nums=number_mask();num=first_number((uint16_t)(nums&~nums0));u=current_ui();if(!u)return;storyteller_visible_choice_count(&pack,&state,&count);if(!state.terminal&&turn>=u->turn_count&&count){if(num&&num<=count){storyteller_apply_choice(&pack,&state,num);turn=page=selected=0;render(turn,page,selected);}else if(up&&!up0){uint8_t old=selected;selected=selected?selected-1:(uint8_t)(count-1);redraw_choice_cursor(old,selected);}else if(down&&!down0){uint8_t old=selected;selected=(uint8_t)((selected+1)%count);redraw_choice_cursor(old,selected);}else if(enter&&!enter0){storyteller_apply_choice(&pack,&state,(uint8_t)(selected+1));turn=page=selected=0;render(turn,page,selected);}}else if(enter&&!enter0){if(state.terminal)return;if(page+1<pages_for(turn))page++;else if(turn+1<u->turn_count){turn++;page=0;}else{turn=u->turn_count;page=0;if(!count){storyteller_advance(&pack,&state);turn=0;}}render(turn,page,selected);}up0=up;down0=down;enter0=enter;clear0=clear;nums0=nums;}}
#ifdef STORY_CART
#include "cart_screen.h"
/* Cartridge list, then that game's title screen. Clear on a title screen goes back to the list when there is more than one game. */
int main(void){uint8_t selected;while(cart_pick()){selected=0;while(title_screen(&selected)){play();close_pack();}close_pack();if(cart_count<2)break;}return 0;}
#else
int main(void){uint8_t selected=0;while(title_screen(&selected)){play();close_pack();}close_pack();return 0;}
#endif
