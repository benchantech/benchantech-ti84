# The story format

A game is a folder:

```
games/my-game/
  game.json            the title screen, the cast, the pictures, the list of stories
  stories/*.json       one file per story
  art/*.png            pictures, if the game has any
```

Build it with `node tools/make-cartridge.cjs games/my-game`.

## What the player sees

The calculator screen is 320 by 240 pixels.

- **Title screen.** The game's title and subtitle, then one tile per story, four to a
  row, up to 16. Arrows move, `enter` opens a story, `clear` quits.
- **Story screen.** The top 80 pixels hold a portrait space on the left, a background in
  the middle and a portrait space on the right. Below is the text. `enter` goes on.
- **Choice screen.** After a scene's last page, a numbered list of choices. `1` to `9`
  picks one; so do up/down and `enter`.
- **Ending screen.** The word ENDING and one line you write. `enter` returns to the title.

All text is drawn in capital letters in one small font (small letters are fine to write;
they are shown as capitals). The font draws letters, digits and these marks only:
`' , - . / : ?`. Every other character shows as a gap: notably `!`, quotation marks,
brackets, `;` and `&`. Curly apostrophes and long dashes are turned into plain ones first.
Accented letters lose their accent or become `?`. So write `MO: WHERE IS IT?` style
dialogue (the speaker's name is added for you), end excited lines with a full stop or
`?`, and spell out "and". The tool notes each character that will not show.

## game.json

(An example with pictures. `games/starter/game.json` is the same game without them.)

```json
{
  "format": "ce-story-game/1",
  "id": "lost-sock",
  "title": "THE LOST SOCK",
  "subtitle": "A STARTER GAME - PRESS ENTER",
  "by": "Sam",
  "story_prefix": "LS",
  "art_prefix": "LP",
  "backgrounds": [
    { "key": "kitchen", "file": "art/kitchen.png" }
  ],
  "cast": [
    { "label": "mo",  "name": "Mo",  "color": "#f5c223", "portrait": "art/mo.png" },
    { "label": "pip", "name": "Pip", "color": "#6dd1a2" }
  ],
  "stories": [
    { "number": 1, "file": "stories/01-lost-sock.json", "tile": "SOCK", "color": "#f5c223" }
  ]
}
```

| Field | Meaning |
|---|---|
| `id` | Name for the output folder and zip. Small letters, digits, dashes. |
| `title` | Top line of the title screen. At most 24 characters. Also the game's name in the list when a calculator holds several games. |
| `subtitle` | Second line. At most 40 characters. May be left out. |
| `by` | Who made it. At most 60 characters. Stored in the files and the README. |
| `credits` | Optional. One line of credit for work you built on, at most 300 characters, printed in the zip's README. |
| `story_prefix` | Two capital letters. Story files are named with them (`LS01S`), and the game's index is `LSCART`. |
| `art_prefix` | Two capital letters. Picture files are named with them (`LPART1`). |
| `backgrounds` | Pictures for the top middle. `key` is the name stories use. May be an empty list. |
| `cast` | 1 to 17 characters. See below. |
| `stories` | 1 to 16 stories, in title-screen order. `number` (1 to 99) names the file; `tile` is the name on the tile, at most 8 characters; `color` is the tile name's colour and may be left out. |

Two games on one calculator must not share a prefix: files with the same name replace
each other. `AR` and `AL` are Alder Ridge's.

### Cast

Each cast member has a `label` (small letters, used inside story files), a `name`, and a
`color` like `#3c78db`. Wherever a cast member's `name` appears in story text or a choice,
as a whole word with the same capitals, it is drawn in that colour automatically.

A name may hold spaces and full stops (`Mr. Okafor`); it is matched exactly as written,
so `Maya's` colours `Maya`, and `maya` or `Mayan` are left alone. A speaker's `name` in a
story file is separate: it is only the label printed before their lines, though it is
coloured too when it equals a cast name.

`portrait` is optional: a square PNG, drawn 74 by 74 (67 by 67 or 74 by 74 both work;
transparency is ignored). `badge` is optional: the name shown across the bottom of the
portrait, at most 8 characters; without it the name in capitals is used, cut to 8.

Colours are drawn on a near-black panel, so choose light, strong colours.

## A story file

```json
{
  "schema_version": "storyteller.route-script/1",
  "route_id": "LS-01",
  "title": "The Lost Sock",
  "speakers": {
    "mo":  { "name": "Mo",  "portrait": "mo" },
    "pip": { "name": "Pip", "portrait": null }
  },
  "facts": ["LOOKED_UNDER_BED", "ASKED_PIP"],
  "entry_scene_id": "start",
  "scenes": [ ... ]
}
```

- `speakers` lists who can talk or be shown in this story. The key is what turns use.
  `name` is printed before their lines (`MO: ...`). `portrait` is a cast `label` whose
  picture to show, or `null` for someone who speaks but is never pictured.
- `facts` are the things the story remembers, as CAPITAL_NAMES. At most 64. A story with
  no branching memory can have an empty list.
- `entry_scene_id` is where the story starts.
- `route_id` and `title` are for you; the calculator does not show them. Give every story
  a different `route_id`.
- Anything else in the file is ignored. Alder Ridge's files also carry `story_id`, `pov`,
  a `title` on each scene and a `label` on each choice, left from the
  tools that wrote them.

### Scenes

A story is a list of scenes. Each scene has an `id`, some `turns`, and **exactly one** way
onward: `choices`, `next`, or `ending`.

```json
{
  "id": "start",
  "background": "kitchen",
  "turns": [ ... ],
  "choices": [
    { "id": "c_bed", "text": "Look under the bed.", "set": ["LOOKED_UNDER_BED"], "next": "bed" },
    { "id": "c_pip", "text": "Ask Pip, very politely.", "set": ["ASKED_PIP"], "next": "pip" }
  ]
}
```

```json
{ "id": "bed", "turns": [ ... ], "next": "decide" }
```

```json
{ "id": "end_found", "turns": [ ... ], "ending": "SOCK FOUND" }
```

- `background` is a background `key`, or leave it out for none.
- `ending` is the one line shown under ENDING: at most 50 characters. Every ending scene
  is a separate ending.
- At most 48 scenes in a story, 16 turns in a scene.

### Turns

A turn is one beat of the story: who is on screen and what is said. The reader presses
`enter` to move through them.

```json
{
  "id": "start_t2",
  "portraits": { "left": "mo", "right": "pip" },
  "background": "garden",
  "requires": { "all": ["ASKED_PIP"] },
  "paragraphs": [
    { "speaker": "mo", "spans": [ { "style": "normal", "text": "Where did the other one go?" } ] },
    { "spans": [ { "style": "normal", "text": "Pip looked at the " },
                 { "style": "term", "text": "ceiling" },
                 { "style": "normal", "text": "." } ] }
  ]
}
```

- `id` must be different for every turn in the story.
- `portraits` (optional): a speaker key for `left`, `right`, both or neither. That speaker
  must have a `portrait` in `speakers`.
- `background` (optional): a different background just for this turn.
- `requires` (optional): show this turn only when the facts match. See "Facts".
- `paragraphs`: one or more. With `speaker`, the paragraph starts with that speaker's
  name and a colon. Without, it is narration.
- `spans`: pieces of text, each with a `style`:

| Style | Looks like | Use for |
|---|---|---|
| `normal` | white | almost everything |
| `term` | yellow | an object that matters |
| `character` | light blue | someone who is not in the cast |
| `emphasis` | green | the word the page turns on |
| `danger` | red | a real risk; rarely |

A screen of text is 50 characters wide and about 10 lines tall, fewer with several
paragraphs; the pictures sit above the text and never take room from it. A long turn simply continues on the next screen (`ENTER MORE`), but one turn
holds at most 24 lines and about 500 characters. Two or three short paragraphs per turn
read best on the small screen.

### Choices

```json
{ "id": "c_garden", "text": "Follow Pip into the garden.",
  "requires": { "all": ["ASKED_PIP"] }, "set": ["FOUND_IT"], "clear": [], "next": "end_found" }
```

- `id` must be different for every choice in the whole story.
- `text`: at most two lines of 46 characters.
- `next`: the scene this choice leads to.
- `requires` (optional): offer this choice only when the facts match.
- `set` / `clear` (optional): facts to turn on or off when it is picked.
- A scene offers at most 9 choices, and the list must fit on the screen: 8 one-line
  choices, or 5 two-line ones. In every situation the reader can get into, at least one
  choice must be on offer.

`next_by` (optional, advanced) sends one choice to different scenes depending on facts.
It is an ordered list tried first; the first entry whose `requires` matches wins,
otherwise `next` is used. Facts the choice itself sets count as on. Keep each entry to one
fact:

```json
{ "id": "c_home", "text": "Go home.", "next": "end_plain",
  "next_by": [ { "requires": { "all": ["FOUND_IT"] }, "next": "end_happy" } ] }
```

### Facts

`requires` has three optional lists:

```json
{ "all": ["A", "B"], "any": ["C", "D"], "none": ["E"] }
```

It matches when every fact in `all` is on, at least one in `any` is on (if `any` is
given), and nothing in `none` is on. Every fact starts off. Only choices change facts.

Typical uses: a later page that differs depending on an earlier choice (two turns with
opposite `requires`), a choice that only appears if something was found, an ending that
depends on what happened.

## Limits at a glance

| | Most |
|---|---|
| Stories in a game | 16 |
| Scenes in a story | 48 |
| Turns in a story / in a scene | 128 / 16 |
| Choices in a story / in a scene | 40 / 9 |
| Facts in a story | 64 |
| Different `requires` on turns in a story | 16 |
| Cast | 17 |
| Pictures used by one story | 24 |
| Size of one story file | 60,000 bytes (roughly 50,000 characters of text) |
| Title / subtitle / tile / ending line | 24 / 40 / 8 / 50 characters |

The tool enforces all of these and names the place when one is exceeded.

## What the tool does with it

`make-cartridge.cjs` compiles each story into one file, packs the pictures into shared
picture files, writes a small index file for the title screen, and adds `STORY.8xp`. Then
the calculator program's own code, built for the computer, opens those files and plays
every path. The same folder always produces the same files, byte for byte.
