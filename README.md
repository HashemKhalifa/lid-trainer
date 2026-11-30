# LiD Trainer

A study app for the German "Leben in Deutschland" test. It is a PWA, so it installs on the iPhone home screen and works offline.

The test has 33 questions: 30 of the 300 general ones plus 3 of the 10 for your Bundesland. You have 60 minutes. 15 correct answers pass the test; naturalization (Einbürgerung) needs 17. Source: [BAMF](https://www.bamf.de/DE/Themen/Integration/ZugewanderteTeilnehmende/Integrationskurse/Abschlusspruefung/abschlusspruefung-node.html).

## How to study

1. **Lernen**: read every question with its answer shown, in official order. The app remembers where you stopped.
2. **Üben**: 20 questions at a time with instant feedback. Questions you got wrong come first, then unseen ones, then the ones you saw longest ago. A question counts as "Sicher" after 3 correct answers in a row.
3. **Prüfung simulieren**: a real exam draw (30 + 3), with a 60-minute timer and no feedback until you submit.

## Data

`public/data/questions.json` holds all 460 official questions from the BAMF Gesamtfragenkatalog, taken from [bamf-lid-dataset](https://github.com/YehorAltshuler/bamf-lid-dataset) and verified by SHA-256. Every answer key was cross-checked against a second dataset parsed independently from the same PDF. Images are full resolution: PNGs are stored as lossless WebP and JPEGs are left unchanged.

Refresh the data with `pnpm data` (needs `cwebp`).

## Develop

```sh
pnpm install
pnpm dev          # http://localhost:5173, also on your LAN for the phone
pnpm test         # domain, storage and catalogue tests
pnpm build && pnpm preview --port 4173 & node scripts/smoke.mjs   # end-to-end in Chrome
```

Progress is stored in the browser (`localStorage`) on each device.

## Deploy

`pnpm build` writes a static site to `dist/`. Any static host works, for example GitHub Pages, Netlify or Cloudflare Pages. On the iPhone, open the URL in Safari, then choose Share → "Zum Home-Bildschirm".
