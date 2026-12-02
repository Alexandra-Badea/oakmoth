# Oakmoth: how its photographs were made

Every photo on the site (`site/`) is rendered from code: no camera, no stock photos, no AI images.

- `pt.c`: a small path tracer. Glass refracts and takes its colour from its thickness, wax glows round a
  lit wick, cloth, wood, plaster and paper have their own textures, and a window's light falls through
  its frame. It finishes each picture like a photograph: exposure, a little bloom round the flame, a film
  tone curve, vignette and fine grain.
- `geo.mjs`: the shapes (turned on a lathe, boxes, cloth sheets, tubes) and the scene file the tracer reads.
- `scene.mjs`: the jars, the props and the shots (`hero`, `night`, `closeup`, `studio`, `collection`,
  `product-<scent>` and `turn`, the jar all the way round in 36 frames). Also the videos' backdrops:
  `cafe-desk` (a 13-inch laptop open on a marble café table, seen square on from where you'd sit, with a
  lit candle, a sprig of eucalyptus, a glass of water and a coffee, a green counter, an espresso machine
  and globe lights melting behind) and `table-phone` (a phone face up on an oak table, from above), each
  with where its
  screen is in the picture.
- `labels.cjs`: draws the jar labels with the site's fonts (from `scents.json`).
- `export.cjs`: turns the renders into the page's WebP files and `og.jpg`, with their crops.

To make them again (Playwright and gcc needed; about 25 minutes on 8 cores):

```
gcc -O3 -march=native -fopenmp pt.c -o pt -lm
node labels.cjs
mkdir -p final
OUT=hero-unlit ./render.sh hero 1080 1350 384 && OUT=hero-lit ./render.sh hero 1080 1350 384 lit
./render.sh night 1080 1350 512 && ./render.sh studio 1080 1350 384 && ./render.sh closeup 900 1125 320
for s in fig bonfire orange linen; do ./render.sh product-$s 900 1125 256; done
./render.sh collection 1500 844 256
for i in $(seq 0 35); do OUT=turn-$(printf %02d $i) ./render.sh turn 560 700 96 frame=$i; done
node export.cjs
```

`render.sh` writes `final/<name>.png` (`OUT` names it, otherwise it's the shot's name).

The room round the page's 3D table (`site/room-day.webp` and `room-night.webp`; about 8
minutes): `PT_PANO=1` makes the tracer look all the way round from the camera's place, and `F.NOCAM` lets
the table top cast its shadow without being seen (the page draws its own). `room.cjs` keeps the light as
light in the WebP files, so the page can light its jars with the same room.

```
for n in day night; do node scene.mjs room-$n final/room-$n.bin 1536 768 256 >/dev/null && PT_PANO=1 ./pt final/room-$n.bin final/room-$n.ppm; done
node room.cjs
```

The videos' backdrops (in `backdrops/`; about 35 minutes). `keys.cjs`
lays out the laptop's keyboard and prints its letters (`T.PLANAR` lays them over the keys from above); the
table is `T.MARBLE`:

```
node labels.cjs && node keys.cjs
SHOT=cafe-desk ./cafe.sh cafe-desk 2560 1440 256 192
OUT=table-phone ./render.sh table-phone 1080 1920 256
node backdrops.cjs
```

`cafe.sh` traces the café twice, as it is and lit by nothing but the laptop's screen, and develops the two
together (`PT_RAW` and `PT_ADD` in `pt.c`), so the video can fade the screen's light on the keys in and out
with the page. The camera looks square at the page on the screen, so the video's zoom (a lens zoom: the
picture only grows) ends with the page filling the frame exactly. `backdrops.cjs` takes out the last few
sparkles and smooths the grain on the laptop's metal.
