# Alder Ridge, for remixers

Alder Ridge is one school week told sixteen times, once from each of sixteen classmates.
The same lunches, bus rides and hallway moments come back in other people's stories, seen
differently. Each story has about 40 scenes and 4 endings (one has 6).

It was written about high-school sophomores, for readers of about that age: friendship,
misunderstandings, who sits where. Nothing in it is unsuitable for younger readers, but
the reading level and length are a teenager's. A remix for a younger child should be
shorter and simpler, and can treat the cast as any age.

## The cast (`cast` in game.json)

Every member has a portrait and a name colour. The label is what story files use.

| Label | Name | | Label | Name |
|---|---|---|---|---|
| `iris` | Iris Bell | | `devon` | Devon Brooks |
| `maya` | Maya Ortiz | | `miles` | Miles Chen |
| `lena` | Lena Cho | | `theo` | Theo Grant |
| `sophie` | Sophie Mercer | | `eli` | Eli Novak |
| `avery` | Avery Shaw | | `rowan` | Rowan Hale |
| `june` | June Park | | `jamie` | Jamie Patel |
| `naomi` | Naomi Reyes | | `lucas` | Lucas Reed |
| `ellie` | Ellie Carter | | `kai` | Kai Morgan |

`yy` is YY, a small reddish-brown talking squirrel who has been around the school so long
that nobody is surprised by him. He turns up in most stories, usually on the right.

Only first names appear on screen. People without a portrait also speak in the stories
(a "Kid", a teacher); add them to a story's `speakers` with `"portrait": null`.

## The places (`backgrounds` in game.json)

| Key | Shows | Used for |
|---|---|---|
| `classroom` | a classroom | class, advisory, library, office |
| `cafeteria` | the lunch room | lunch tables, the snack machine |
| `hallway` | a corridor with lockers | halls, stairs, between classes |
| `school_bus` | inside the bus | every bus scene |
| `school_field` | the field outside | courtyard, steps, anywhere outdoors |
| `family_room` | a living room | home, evenings, texting at night |

## Staging habits the stories keep

- The story's own character, when shown, is on the left.
- A character keeps the same side across the pages of one moment.
- Scene-setting pages show nobody; a page about someone's thoughts shows them alone.

## The files

`stories/AR-C01-iris.json` to `AR-C16-kai.json` are the sources of the original
calculator release with private project details removed. No story text or choice changed. Files
built from them carry a different source stamp from the originals (see the README) and have not
been run on a calculator. They are long
(90 to 145 KB each). To learn the format read `games/starter` and
`docs/STORY-FORMAT.md`; open these to see how a full-size story is staged.
