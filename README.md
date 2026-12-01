# Stampie

Turn any image into a stylized stamp print with engraved lines or a halftone dot grid.

## Features
- Upload or drop any image
- Select None, Engraved, Halftone, Noisy or Clean effects (Clean currently uses the Engraved renderer)
- Composite print effects over the original photo with adjustable strength, blend mode and ink colour
- Engraved ink blends smoothly between shadow and highlight colours, with optional per-pixel photo tint and independent original-photo opacity
- Use Palette to fill line shadow, line highlight, paper and border colours
- Wavy engraved lines whose thickness follows the image (dark = thick, light = thin)
- Halftone dot grids with adjustable size, spacing, shape, angle and contrast
- Noisy applies seeded mid-gray-centered block grain and dust over the untouched photo using Overlay or Soft light; grain amount controls contrast and grain size controls block scale
- Optional seeded grain overlay for other effects; paper-edge roughness does not modify the effect or perforations
- Curve styles: Wave, Ripple, Flowing, Straight, plus amount, frequency, tilt and angle controls
- Adjustable Photo tint (colour blend), defaulting to 12%
- Optional stamp frame with perforated edges
- Text layouts including caption, classic, modern, corner tabs and in-frame overlays
- Export as PNG, SVG, WebP or JPG, as art only (transparent) or as a full poster; SVG embeds the composed photo/effect to match the preview

## Run it
```bash
npm install
npm run dev
```
Open the URL Vite prints (usually http://localhost:5173).

## Build
```bash
npm run build     # outputs to dist/
npm run preview   # serve the build locally
```

## Project structure
```
src/engine.js   Rendering engine (canvas, SVG export), no dependencies
src/App.jsx     UI and export handling
src/styles.css  Styles (light and dark)
```

## Push to GitHub
```bash
git init
git add .
git commit -m "Initial commit: Stampie"
git branch -M main
git remote add origin https://github.com/<your-username>/stampie.git
git push -u origin main
```

## Deploy to GitHub Pages (optional)
`vite.config.js` already uses `base: './'`, so the contents of `dist/` can be served from any path. Build, then publish `dist/` with your preferred method (for example the `gh-pages` package or a GitHub Actions Pages workflow).
