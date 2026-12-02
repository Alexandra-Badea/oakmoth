# Oakmoth

A website for Oakmoth, a small candle studio in London, told by one candle in 3D: it lights itself as the page opens, changes scent as you scroll and turns when you drag it. Under it is what a small shop needs to sell: four scents, a basket, refills and opening hours. Built with HTML, CSS and WebGL, with no libraries.

**Live:** [oakmoth.pagesbyalexa.com](https://oakmoth.pagesbyalexa.com/)

![The opening of the page](docs/hero.webp)

> Oakmoth is a made-up shop. The page is real: the basket works, checkout says the online shop opens soon and gives the phone number (in the range Ofcom keeps for film and TV, so it can't ring anyone), and the page asks search engines not to index it.
>
> Designed and built by Alexandra Badea · [Pages by Alexa](https://pagesbyalexa.com)

## What's on the page

- **One candle, the whole way down.** The page is a story in nine chapters: the opening, the four scents (the same jar changes its glass, wax and label as you scroll), the glass, a wax pour, an evening with three candles lit, and the set of four.
- **A candle you can touch.** Tap it to blow it out or light it again; drag it to turn it round, and it settles with its label forward.
- **A real room.** The jar stands on a linen runner on an oak table, in a room with a French window the sun comes in by, a window onto a garden and a lamp that's on in the evening. The room moves the right way as the camera goes round, lights the jars and is what their glass reflects. A lens softens what's out of focus.
- **A steady flame.** It breathes slowly and only wavers when a breath of air reaches it, the way a candle does in a still room.
- **A basket.** Add a scent and the jar flies into it; it says how much more gets free delivery.
- **Refills, the studio's hours and a phone number you can tap.**

![An evening with three candles lit](docs/evening.webp)

![On a phone](docs/phone.webp)

## Made in code

There are no photographs, stock images or AI images anywhere.

- **The 3D** (`site/gl.js`, `site/scene.js`): a small WebGL2 renderer written for this page. The window's light and shadows, glass that bends and tints what's behind it, wax lit from inside, the flames, and a lens. About 70 KB of script, against 600 KB for three.js.
- **The room, the photos and the videos' backdrops** (`photos/`): a path tracer in C renders the room round the table as two panoramas (by day and in the evening), the photos shown where a device can't draw 3D, and the café laptop and the table for the videos. See [photos/README.md](photos/README.md).

## Checked

- Phones, tablets held either way, laptops, short laptop screens and 2560px monitors, with no sideways scrolling or phones zooming out. Wide screens put the words on the left and the jar on the right; tall ones put the jar high and the words below.
- Where WebGL isn't available, the rendered photos stand in.
- Works with motion turned off.

## Run it

You need Node 20 or newer. Nothing to install.

```
npm run dev      # builds dist/ and serves it at http://localhost:4321
npm run build    # just dist/
```

`build.mjs` puts the page's scripts into one, adds the font and copies the pictures. On Vercel it runs by itself (`vercel.json`).

The live site is served from [personal-site](https://github.com/Alexandra-Badea/personal-site) (`previews/oakmoth/`), where the videos of it are recorded too; the videos are in [pages-by-alexa-social](https://github.com/Alexandra-Badea/pages-by-alexa-social).
