# DRAPE — AI-Powered Virtual Fitting Room

> A mobile-first React prototype for a B2C virtual fitting room & contextual AI stylist — built for modest fashion, plus-size inclusive, and universal shoppers.

## 🌿 Live Demo

Deployed via Vercel. See the [live app](https://drape-fitting-room.vercel.app) *(update URL after deploy)*

---

## ✨ Features

- **Universal Rack** — import from any e-commerce URL, upload from your closet, or **take/upload a screenshot** from any website
- **Fitting Room** — dynamic styling toggles (tuck/untuck, open/close, hijab drape style), AI visualization
- **AI Stylist** — contextual chat with Modest Mode filters and Hype Woman / Honest Editor personality modes
- **Inclusive Mannequins** — standard + hijabi models in XS–XL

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

`build.js` merges `mockData.js`, `UniversalRack.jsx`, `FittingRoom.jsx`, `AIStylist.jsx` and `App.jsx` into one script inside `template.html`, with a single `React` hooks line at the top. Don't put `import`/`export` or your own `const { ... } = React;` lines in the sources.

## 📁 Structure

```
template.html            # Page shell: fonts, design tokens, CDN scripts
build.js                 # Rebuilds index.html from the sources below
index.html               # Generated — the file Vercel serves
mockData.js              # Mock garments, mannequins, AI responses
UniversalRack.jsx        # Screen 1: Home / Rack (link import, uploads, category picker)
FittingRoom.jsx          # Screen 2: Core fitting engine
AIStylist.jsx            # Screen 3: AI chat drawer
App.jsx                  # Global state + navigation
api/import-product.js    # Vercel function: reads a product link (Shopify JSON, else page tags)
```

## 🎨 Design System

| Token | Value |
|-------|-------|
| Sage Green | `#8A9E8C` |
| Warm Beige | `#C9B99A` |
| Espresso CTA | `#3D3530` |
| Gold | `#C4A96D` |
| Background | `#FAF9F7` |
| Display Font | Cormorant Garamond |
| Body Font | Inter |
