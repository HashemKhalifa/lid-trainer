# LiD Trainer

A calm study app for the German **Einbürgerungstest** / **Leben in Deutschland** test, with every question translated to English. It is a PWA: it installs on the iPhone home screen, keeps your progress on the device and works offline.

**Open it:** https://hashemkhalifa.github.io/lid-trainer/ · [English page](https://hashemkhalifa.github.io/lid-trainer/en/)

| Home | Lernen (with English) | Üben | Prüfung |
|---|---|---|---|
| <img src="docs/screenshots/light-home.png" width="200" alt="Home screen with reading and mastery rings"> | <img src="docs/screenshots/light-learn.png" width="200" alt="Learn card with the correct answer and English translation"> | <img src="docs/screenshots/light-practice.png" width="200" alt="Practice card after a wrong answer"> | <img src="docs/screenshots/light-exam.png" width="200" alt="Mock exam with question grid and timer"> |
| <img src="docs/screenshots/dark-home.png" width="200" alt="Home screen, dark mode"> | <img src="docs/screenshots/dark-learn.png" width="200" alt="Learn card, dark mode"> | <img src="docs/screenshots/dark-practice.png" width="200" alt="Practice card, dark mode"> | <img src="docs/screenshots/dark-exam.png" width="200" alt="Mock exam, dark mode"> |

## Install on iPhone

Open the link in **Safari**, tap **Share → Zum Home-Bildschirm**, and always start it from the home-screen icon. Home-screen apps keep their data; a Safari tab left unused for 7 days may not.

The test has 33 questions: 30 of the 300 general ones plus 3 of the 10 for your Bundesland. You have 60 minutes. 15 correct answers pass the test; naturalization (Einbürgerung) needs 17. Source: [BAMF](https://www.bamf.de/DE/Themen/Integration/ZugewanderteTeilnehmende/Integrationskurse/Abschlusspruefung/abschlusspruefung-node.html).

## How to study

1. **Lernen**: read every question with its answer shown, in official order. Tap **EN** for the English translation. The app remembers where you stopped.
2. **Üben**: 20 questions at a time with instant feedback. Questions you got wrong come first, then unseen ones, then the ones you saw longest ago. A question counts as "Sicher" after 3 correct answers in a row.
3. **Prüfung simulieren**: a real exam draw (30 + 3), with a 60-minute timer and no feedback until you submit.

## Data

`public/data/en.json` holds English translations of all 460 questions, written for this app as a study aid (not official). Each batch was checked against the German by a second reviewer, and every number was compared mechanically.

`public/data/questions.json` holds all 460 official questions from the BAMF Gesamtfragenkatalog, taken from [bamf-lid-dataset](https://github.com/YehorAltshuler/bamf-lid-dataset) and verified by SHA-256. Every answer key was cross-checked against a second dataset parsed independently from the same PDF. Images are full resolution: PNGs are stored as lossless WebP and JPEGs are left unchanged.

Refresh the data with `pnpm data` (needs `cwebp`).

## Develop

```sh
pnpm install
pnpm dev          # http://localhost:5173, also on your LAN for the phone
pnpm test         # domain, storage and catalogue tests
pnpm build && pnpm preview --port 4173 & node scripts/smoke.mjs   # end-to-end in Chrome
```

## Moving around

- **Touch:** swipe a card left for the next question and right for the previous one. Swipe in from the left edge (or use Android's back gesture) to close a session or the catalog, and swipe a zoomed picture down to put it away. The buttons keep working too.
- **Desktop:** <kbd>A</kbd>–<kbd>D</kbd> or <kbd>1</kbd>–<kbd>4</kbd> answer, <kbd>←</kbd> <kbd>→</kbd> move between cards, <kbd>Enter</kbd> goes on, <kbd>Esc</kbd> closes. The browser's back button closes views as well.

- **Catalog:** 50 questions per page, with ‹ › arrows above and below the list (or <kbd>←</kbd> <kbd>→</kbd> on desktop). Searching or filtering starts again at page one.
It works on phones in portrait and landscape, on tablets and in desktop browsers.

## Appearance

Use the three icons at the top right of the home screen: **Automatisch** (follows the iPhone's light/dark setting), **Hell** or **Dunkel**. The app remembers your choice.

## Your progress

Progress is stored on the device in IndexedDB (older `localStorage` data moves over automatically). Use **Fortschritt sichern** on the home screen to save it as a file, e.g. in iCloud Drive, and **Wiederherstellen** to load it on a new phone.

## Deploy

`pnpm run deploy` runs the tests, builds, and publishes `dist/` to the `gh-pages` branch, which GitHub Pages serves. Installed apps pick up the new version on their next online start.
