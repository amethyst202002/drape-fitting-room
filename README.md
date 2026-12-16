# DRAPE — AI-Powered Virtual Fitting Room

> A mobile-first React prototype for a B2C virtual fitting room & contextual AI stylist — built for modest fashion, plus-size inclusive, and universal shoppers.

## 🌿 Live Demo

Deployed via Vercel. See the [live app](https://drape-fitting-room.vercel.app) *(update URL after deploy)*

---

## ✨ Features

- **Universal Rack** — import from any e-commerce URL, upload from your closet, or **take/upload a screenshot** from any website
- **Share to DRAPE** — send a shop page straight to the rack: on Android, install DRAPE to the home screen and pick it from any app's Share menu (`share_target` in `manifest.webmanifest`); on a computer or iPhone Safari, use the "Send to DRAPE" bookmark from the rack's "Send shops to DRAPE" sheet. The bookmark also sends the page's own picture, name and price, which helps with shops that block the importer. Both open `/?share=1&url=…`
- **Fitting Room** — an arched mirror over a brass rail of your pieces: tap a piece to put it on or take it off, then Visualize. Styling toggles (tuck/untuck, open/close, hijab drape style)
- **Showcase carousel** — pieces circle the mirror; opens for a saved look, a shop's collection (2+ pieces from one brand) or "Spin my rail". Swipe to spin, tap or drag a piece up onto the mirror to try it on
- **AI Stylist** — contextual chat with Modest Mode filters and Hype Woman / Honest Editor personality modes
- **Shop-window mannequins** — glossy plastic mannequins rendered in 3D, sizes S to 2XL, front and back
- **Every kind of piece** — tops, bottoms, outerwear, hijabs and hats, belts, shoes, bags and accessories (jewellery, watches, sunglasses). Imports guess the category (English and Arabic words); uploads and screenshots ask what the piece is. One hijab, belt, pair of shoes and bag is worn at a time; tops, layers and jewellery can stack

## 🚀 Run Locally

```bash
npx vercel dev
# → open http://localhost:3000  (also runs the /api product importer)
```

`npx serve .` still shows the app, but link import then falls back to microlink.io because `/api` isn't running.

## 🛠 Editing the code

`index.html` is what Vercel serves. It is **generated** from the source files, so edit the sources, then rebuild:

```bash
node build.js
```

`build.js` merges `mockData.js`, `UniversalRack.jsx`, `Carousel.jsx`, `FittingRoom.jsx`, `AIStylist.jsx` and `App.jsx` into one script inside `template.html`, with a single `React` hooks line at the top. Don't put `import`/`export` or your own `const { ... } = React;` lines in the sources.

## 📁 Structure

```
template.html            # Page shell: fonts, design tokens, CDN scripts
build.js                 # Rebuilds index.html from the sources below
index.html               # Generated — the file Vercel serves
mockData.js              # Mannequin list, categories + category guessing, AI responses
mannequins/              # Mannequin pictures (front/back) + the Blender script that renders them
UniversalRack.jsx        # Screen 1: Home / Rack (link import, uploads, category picker)
Carousel.jsx             # Rotating showcase for saved looks and shop collections
FittingRoom.jsx          # Screen 2: mirror + rail fitting room, try-on
AIStylist.jsx            # Screen 3: AI chat drawer
App.jsx                  # Global state + navigation
api/import-product.js    # Vercel function: reads a product link (Shopify JSON, else page tags)
```

## 🎨 Design System

Evening boutique: aubergine ground, brass accents, serif display type. Tokens live in `template.html` `:root`.

| Token | Value |
|-------|-------|
| Background | `#1E1B22` |
| Surfaces | `#2A2530`, `#3A3341` |
| Brass (accent, buttons) | `#C9A46A` |
| Light brass | `#E2C48F` |
| Text on brass | `#1E1B22` |
| Text | `#F3EEE8` |
| Display Font | Bodoni Moda |
| Body Font | Manrope |

## Switching on real try-on (OpenRouter, Gemini or FASHN)

"Visualize Fit" sends your uploaded photo and the garments to a try-on service through `api/try-on.js`.
The styling toggles (tuck, open/closed jacket, hijab style) are sent as instructions.
It stays off until ONE key is added in Vercel. If more than one is there, OpenRouter is used first, then Gemini, then FASHN.

### Option A: OpenRouter (pays from your OpenRouter credit)
Uses Google's Nano Banana 2.1 image model (`google/gemini-nano-banana-2.1`) through OpenRouter and dresses
the whole outfit, hijab, shoes, bags and jewellery included, in one picture. About $0.034 per look at 1K.
Failed pictures are not charged.

1. At openrouter.ai, add credit, then open Keys and create a key.
2. In Vercel open the `virtual-fitting-room` project, then Settings, then Environment Variables.
3. Add a variable named `OPENROUTER_API_KEY` with the key as its value (Production and Preview).
4. Redeploy (Deployments, then the latest one, then Redeploy).

Optional: `OPENROUTER_MODEL` picks a different OpenRouter image model, for example
`google/gemini-nano-banana-3`. If you run out of credit, the app says so.

### Option B: Gemini (Google)
Dresses the whole outfit, hijab included, in one picture. About $0.034 per look (1K image,
model `gemini-nano-banana-2.1`). Image models have no free tier in the API, so the key needs billing:
Google asks for a $5 minimum prepay the first time.

1. Go to aistudio.google.com, sign in with your Google account, click "Get API key", then "Create API key".
2. In AI Studio set up billing for that key's project (Google's $5 minimum prepay).
3. In Vercel open the `virtual-fitting-room` project, then Settings, then Environment Variables.
4. Add a variable named `GEMINI_API_KEY` with the key as its value (Production and Preview).
5. Redeploy (Deployments, then the latest one, then Redeploy).

Optional: `GEMINI_IMAGE_MODEL` picks a different Gemini image model (for example `gemini-3-pro-image`,
higher quality at about $0.134 per look).

### Option C: FASHN
A dedicated try-on model. Dresses one piece at a time, about $0.075 per piece, $7.50 minimum top-up.
It does clothing only, so with FASHN the app dresses the clothes and says which shoes, bags, belts or jewellery it left out. Gemini places all of them.
Create an API key in the FASHN app (API section), then add it in Vercel as `FASHN_API_KEY` the same way.

Never put a key in the code or commit it. Without a key the app shows
"Real try-on isn't switched on yet" instead of a result.

The mannequins are glossy shop-window figures made for DRAPE in Blender (`mannequins/`, sizes S to 2XL, front and back; re-render them with `mannequins/render-all.sh`, which needs the free `bpy` Python package). Gemini is told to keep them as mannequins. FASHN is built for photos of people, so a mannequin may come out less well there; an uploaded full-length photo works with both.
