# LiD Trainer

A calm study app for the German **Einbürgerungstest** / **Leben in Deutschland** test, with every question translated to English and explained. It is a PWA: it installs on the iPhone home screen, keeps your progress on the device and works offline.

**Open it:** https://hashemkhalifa.github.io/lid-trainer/ · [English page](https://hashemkhalifa.github.io/lid-trainer/en/) · [all questions](https://hashemkhalifa.github.io/lid-trainer/katalog)

| Home | Question page | Catalog | Lernen (with English) | Üben | Prüfung |
|---|---|---|---|---|---|
| <img src="docs/screenshots/light-home.png" width="150" alt="Home screen with exam readiness, reading and mastery rings"> | <img src="docs/screenshots/light-question.png" width="150" alt="Question 21 with its answer marked, breadcrumbs and explanation"> | <img src="docs/screenshots/light-catalog.png" width="150" alt="Catalog with search, filters and page arrows"> | <img src="docs/screenshots/light-learn.png" width="150" alt="Learn card with the correct answer and English translation"> | <img src="docs/screenshots/light-practice.png" width="150" alt="Practice card after a wrong answer"> | <img src="docs/screenshots/light-exam.png" width="150" alt="Mock exam with question grid and timer"> |
| <img src="docs/screenshots/dark-home.png" width="150" alt="Home screen, dark mode"> | <img src="docs/screenshots/dark-question.png" width="150" alt="Question page, dark mode"> | <img src="docs/screenshots/dark-catalog.png" width="150" alt="Catalog, dark mode"> | <img src="docs/screenshots/dark-learn.png" width="150" alt="Learn card, dark mode"> | <img src="docs/screenshots/dark-practice.png" width="150" alt="Practice card, dark mode"> | <img src="docs/screenshots/dark-exam.png" width="150" alt="Mock exam, dark mode"> |

## The test

33 questions: 30 of the 300 general ones plus 3 of the 10 for your Bundesland, so 310 matter for you. You have 60 minutes. 15 correct answers pass the test; naturalisation (Einbürgerung) needs 17. Source: [BAMF](https://www.bamf.de/DE/Themen/Integration/ZugewanderteTeilnehmende/Integrationskurse/Abschlusspruefung/abschlusspruefung-node.html).

## Install on iPhone

Open the link in **Safari**, tap **Share → Zum Home-Bildschirm**, and always start it from the home-screen icon. Home-screen apps keep their data; a Safari tab left unused for 7 days may not. After one online start the whole app, all questions and images included, works offline.

## Features

1. **Lernen**: every question in official order with its answer shown. **EN** shows the English translation under the German text. The app remembers where you stopped.
2. **Üben**: 20 questions at a time with instant feedback, ordered by spaced repetition: questions you got wrong last time first, then reviews that are due (a question rests 10 minutes after one right answer, then 1, 3, 7, 16 and 35 days as the streak grows), then unseen ones (those already read in Lernen first). A question counts as „Sicher“ after 3 correct answers in a row.
3. **Prüfung simulieren**: a real exam draw (30 + 3) with a 60-minute timer and no feedback until you submit.

On home, when they apply: **Fehler wiederholen** (everything you got wrong last time), **Gemerkte üben** (your bookmarks) and **Bundesland-Fragen** (all 10 questions of your Bundesland, the ones you need most first).

- **Prüfungsreife** (top of home): the score you would most likely get today („≈ 28 von 33“), the chance of reaching 17 (Einbürgerung) and 15 (bestanden), and your last exam scores as a small line between the 15 and 17 marks. Each question gets a chance from your history: 25 % (guessing) if never answered, otherwise a smoothed share of right answers that rises with the streak and is capped at 50 % if you missed it last time; the exam's random 30 + 3 are then combined exactly. See `src/domain/readiness.ts`.
- **Prüfungstermin und Tagesziel** (foot of the Prüfungsreife card): „Prüfungstermin eintragen“ opens the phone's own date field (the wheel on the iPhone; today or later). Then home counts down („Prüfung am Fr, 15. Januar · noch 44 Tage“) and sets a daily goal („Tagesziel: 25 Fragen · heute 12 geschafft“, with a bar) and a button that practises what is left of it, in the Üben order. The goal spreads the questions of your 310 that still need work (not yet right twice in a row, or due again by the repetition schedule) over the days until the exam, keeping the day before for a mock exam: 10 to 60 a day (fewer when fewer are left); every distinct question answered today counts. When everything sits, it says „Nur wiederholen“ and offers a Probeprüfung; on the day itself it wishes luck. Days are the phone's calendar days (midnight, summer time). See `src/domain/plan.ts`.
- **Vorlesen** (switched off for now with `AUDIO` in `src/ui/view.ts`, until recorded natural voices replace the browser's robotic one): the speaker icon on a card (Lernen, Üben, a question page; not in the exam, which has no audio either) reads it aloud in German with the phone's own voice (Web Speech API, works offline on the iPhone): the question, then the answers as „A: …, B: …“ (picture answers as „Bild 1“). Where the answer shows, it goes on with the right answer and the explanation; in Üben, a tap after answering reads just those. A tap while it reads stops it („Stopp“), and so does the next card, leaving or switching apps. It prefers a German voice on the device and an enhanced/premium one where installed (iPhone: Settings → Accessibility → Spoken Content → Voices → German); without a German voice the icon does not appear. See `src/domain/speech.ts` (what is read, in sentence-sized pieces) and `src/ui/speech.ts` (the engine).
- **Als PDF**: all 310 questions of your Bundesland as one A4 PDF to print or read without the app (about 54 pages, ~2 MB): a title block (catalog date, source BAMF, link to the site), questions 1–300 and then the state's 10, every answer with the right one marked by ✓ and bold type (fine in black and white), the pictures with their photo credits, and the short explanation in small type. Home and the catalog link your state's PDF („Alle 310 Fragen als PDF (Bayern)“, opened in a new window, so the home-screen app keeps its own); [`/fragen-pdf`](https://hashemkhalifa.github.io/lid-trainer/fragen-pdf) lists all 16. The build draws them with Chrome (see [SEO](#seo)). The service worker leaves PDFs to the network: never precached or kept, and offline a PDF link gets the browser's offline page, not the app.
- **Merken**: the bookmark icon on a card (Lernen, Üben, Katalog, a question page; not in the exam). The catalog's **Gemerkt** filter lists them.
- **Verlauf** (`/verlauf`, „Alle anzeigen“ under Letzte Prüfungen): the last 50 exams with date, score and verdict, and a chart with the 15 and 17 lines.
- **Katalog**: all questions with answers, 50 per page with ‹ › arrows, a sideways swipe on the list or <kbd>←</kbd> <kbd>→</kbd>. Search, filter by Falsch / Neu / Lernend / Sicher / Gemerkt. Type a number (`21`, `Nr. 21`, `by 3`, `BY-3`) to put that question first; Enter (Go on the iPhone) opens it.
- **Question pages** (`/frage/21`): the question, its answer, a short explanation, the topic or Bundesland, previous/next and related questions.
- **English**: translations of all 460 questions (EN switch) and English explanations; static English pages for search (see [SEO](#seo)).
- **Appearance**: the three icons at the top right of home: **Automatisch** (follows the system), **Hell**, **Dunkel**. Remembered per device.

### Gestures and keys

- **Touch:** swipe a card left for the next question and right for the previous one. Swipe in from the left edge (or Android's back gesture) to close a session or the catalog; swipe a zoomed picture down to put it away. Buttons keep working too.
- **Desktop:** <kbd>A</kbd>–<kbd>D</kbd> or <kbd>1</kbd>–<kbd>4</kbd> answer, <kbd>←</kbd> <kbd>→</kbd> move between cards, <kbd>Enter</kbd> goes on, <kbd>M</kbd> merkt the question (<kbd>B</kbd> too in Lernen and on a question page, where it is not an answer), <kbd>V</kbd> reads it aloud (again: stop), <kbd>Esc</kbd> closes. Browser back and forward move between views.

It works on phones in portrait and landscape, on tablets and on desktop.

## Your progress and backups

Progress, bookmarks, exam history and the exam date are stored on the device in IndexedDB (older `localStorage` data moves over automatically). The app asks the browser to keep this storage; when it agrees, the backup card says „Auf diesem Gerät dauerhaft gespeichert.“ **Fortschritt sichern** on home saves everything as a file (e.g. to iCloud Drive), **Wiederherstellen** loads it on another phone.

## URLs

Everything lives below https://hashemkhalifa.github.io/lid-trainer/.

App screens (deep links, reloads and back/forward work):

| Path | Screen |
|---|---|
| `/` | home; `/?land=by` chooses that Bundesland once, then becomes `/` |
| `/katalog?suche=Wappen&filter=gemerkt&seite=2` | catalog with search, filter (`falsch`, `neu`, `lernend`, `sicher`, `gemerkt`) and page |
| `/frage/21`, `/frage/by-3` | one question with its answer (general by number, state as `<Land>-<n>`) |
| `/lernen/57` | Lernen at question 57 |
| `/ueben/3`, `/pruefung/12` | the running practice or exam at that card |
| `/lernen/ergebnis`, `/ueben/ergebnis`, `/pruefung/ergebnis` | the result of that session |
| `/verlauf` | exam history |

A link to a session that no longer exists, or to an unknown path, opens home.

Static pages, prerendered for search engines (each also works without JavaScript):

| Path | Page | App |
|---|---|---|
| `/frage/21` … `/frage/300`, `/frage/by-1` … (460) | question, answer, explanation, links | the app redraws the same markup and takes over |
| `/katalog` | all 460 questions with answers, as links | stays as served on a first visit; its button opens the app catalog |
| `/bundesland/bayern` (16) | the state's 10 questions with explanations, test format | stays as served; „Mit Bayern üben“ opens `/?land=by` |
| `/thema/geschichte` (7 topics) | the general questions of one topic | stays as served |
| `/fragen-pdf` | the 16 printable PDFs with their length and size (no English twin, so no hreflang) | stays as served |
| `/pdf/einbuergerungstest-bayern.pdf` (16, German state slugs) | the PDF itself: all 310 questions of that state | none (a file) |
| `/en/` | English landing page | none |
| `/en/question/21`, `/en/question/by-3` (460) | English question, answers with the German original, explanation | none (static, links into the app) |
| `/en/state/bayern` (16), `/en/catalog` | English twins of the state pages and the catalog | none |

`/lernen`, `/ueben`, `/pruefung`, `/verlauf` and `404.html` are the app shell with `noindex`. GitHub Pages has no SPA fallback, so the build writes a file for every path: `/x` is served from `x.html`, and anything else (e.g. `/lernen/57`) from `404.html`, which boots the app at that URL. The service worker opens German app pages offline from the cached shell; it never answers `/en/` pages with it.

## SEO

- `pnpm build` runs `scripts/prerender.mjs` after `vite build`. It loads `src/seo/build.ts` through Vite, so the German pages are drawn by the app's own views (`src/ui/view.ts`, `src/ui/pages.ts`) into `dist/index.html` as the template (hashed bundle URLs stay right). The English pages come from `src/seo/english.ts` with the stylesheet of `en/index.html`.
- Just before it, `scripts/pdf.mjs` writes the 16 PDFs into `dist/pdf/`: `src/seo/print.ts` is the print page per Bundesland, Google Chrome (playwright-core, one browser, four pages in parallel, a few seconds) prints it to A4 with page numbers, the pictures resampled to about 200 dpi JPEG on the way. All text is set in the site's serif (Iowan Old Style, else Palatino/Georgia); the system sans is a variable font on the Mac that Chrome could only embed as Type 3 glyphs. Without Chrome, or if any picture or PDF fails, the build fails. `prerender.mjs` then reads their length and size for `/fragen-pdf`.
- Every page has its own title, description, self-referencing canonical, Open Graph tags and BreadcrumbList JSON-LD. German and English twins name each other with `hreflang` (`x-default` is German). English question pages also carry Education Q&A (`Quiz` with `Flashcard` questions), which Google supports for English only; the answer is visible on the page.
- `dist/sitemap.xml` is generated from the same page list: every indexable URL with its hreflang pair and `lastmod` = `CONTENT_DATE` in `src/seo/site.ts` (bump it when the content changes, not per build).
- Home links the catalog, the 16 Bundesländer, the topics and `/fragen-pdf` (the catalog and every Bundesland page link it too, a Bundesland page also its own PDF); `/en/` links the English catalog and states. Every question is at most two clicks from home (German) or from `/en/` (English).
- `pnpm seo-check` checks `dist/` like a crawler: sitemap URLs served, one canonical and one h1, unique titles and descriptions, reciprocal hreflang, JSON-LD parses, Flashcard data matches the visible answer, no broken internal links, noindex on app routes, images with width and height, no app bundle on English pages, click depth, every linked PDF a whole PDF (header, end mark, pages) and `/fragen-pdf` linking each of the 16 in `dist/pdf/`.

### Search Console

1. In [Google Search Console](https://search.google.com/search-console) add a **URL-prefix** property for `https://hashemkhalifa.github.io/lid-trainer/` (a domain property is not possible on `github.io`).
2. Choose **HTML file** verification and put the downloaded `google….html` into `public/`; Vite copies it to `dist/`, so it is served at `/lid-trainer/google….html` after the next deploy. Then press **Verify**.
3. Under **Sitemaps** submit `sitemap.xml` (i.e. `https://hashemkhalifa.github.io/lid-trainer/sitemap.xml`). A `robots.txt` inside `/lid-trainer/` is ignored (only the domain root's counts), so the sitemap is submitted here.
4. Use **URL inspection** on `/frage/21` and `/en/question/21` to request indexing and check the rendered page.

## Data

- `public/data/questions.json`: all 460 official questions from the BAMF Gesamtfragenkatalog, taken from [bamf-lid-dataset](https://github.com/YehorAltshuler/bamf-lid-dataset) and verified by SHA-256. Every answer key was cross-checked against a second dataset parsed independently from the same PDF. Images are full resolution (PNGs as lossless WebP, JPEGs unchanged). Refresh with `pnpm data` (needs `cwebp`).
- `public/data/en.json`: English translations of all 460 questions, written for this app as a study aid (not official). Each batch was checked against the German by a second reviewer, and every number was compared mechanically.
- `public/data/explain.json`: for every question its topic and a short explanation in German and English (`{ topic, de, en }`), written for this app (not official). `pnpm data` does not touch the two hand-written files.
- `src/ui/image-sizes.json`: width and height of every question image, written by `scripts/image-sizes.mjs` (part of `pnpm build`), so images never shift the layout.

## Project structure

```
index.html, en/index.html   the app's page and the English landing page (its <style> is shared by all English pages)
src/main.ts                 controller: state, rendering, history layers, gestures and keys, taking over prerendered pages
src/domain/                 pure, tested logic: model (schemas), app (reducer), rules, readiness, plan (exam date, daily goal),
                            route (URLs), links (prev/next/related), search, catalog, nav, speech (what Vorlesen reads, voice choice)
src/ui/                     view.ts (HTML templates), pages.ts (catalog/Bundesland/topic pages), gestures.ts, html.ts,
                            speech.ts (Web Speech wrapper for Vorlesen)
src/services/Store.ts       IndexedDB storage, backups
src/seo/                    site.ts (head, JSON-LD, hreflang, sitemap), build.ts (every prerendered file), english.ts,
                            print.ts (the print page each PDF is made from)
public/                     data, icons, manifest, sw.js (service worker), og-image.png
scripts/
  pdf.mjs                   writes the 16 PDFs into dist/pdf/ with Chrome (pdf-info.mjs: page count, size, validity)
  prerender.mjs             writes the static pages, 404/app shells and sitemap.xml into dist/
  image-sizes.mjs           writes src/ui/image-sizes.json
  seo-check.mjs             checks dist/ for search engines
  pages-server.mjs          serves dist/ like GitHub Pages (pages-resolve.mjs: the path → file rules)
  smoke.mjs                 end-to-end test in real Chrome
  screens.mjs               screenshots (README and design review)
  fetch_data.py             downloads the question catalogue
  deploy.sh                 test, build, check, publish
```

## Commands

```sh
pnpm install
pnpm dev                 # http://localhost:5173/lid-trainer/, also on your LAN for the phone (app only, no prerendered pages)
pnpm test                # unit tests (domain, storage, SEO helpers, the whole prerendered site)
pnpm build               # image sizes, type check, vite build, PDFs, prerender into dist/ (needs Google Chrome)
pnpm serve               # dist/ like GitHub Pages at http://localhost:4174/lid-trainer/
pnpm seo-check           # after a build
pnpm smoke               # after a build: end-to-end in Chrome (starts its own server; URL=… to test another)
node scripts/screens.mjs /tmp/shots --readme   # after a build; --readme refreshes docs/screenshots
pnpm run deploy          # see below
```

The app is served under `/lid-trainer/` (Vite `base`) in development as on GitHub Pages. The build (for the PDFs), the smoke and screenshot scripts need Google Chrome installed (Playwright `channel: 'chrome'`).

## Deploy

`pnpm run deploy` (`scripts/deploy.sh`) runs the tests, builds, runs the SEO check and publishes `dist/` to the `gh-pages` branch, which GitHub Pages serves. Installed apps pick up the new version on their next online start.
