// End-to-end smoke test of the production build in real Chrome at iPhone Pro Max size.
// Usage: pnpm build && node scripts/smoke.mjs [screenshot-dir]
// Serves dist/ itself the way GitHub Pages does (scripts/pages-server.mjs: /x is x.html, unknown paths are 404.html
// with status 404), so deep links meet the live site's statuses. URL=http://… tests a server of your own instead.
import { chromium } from 'playwright-core'
import { startPagesServer } from './pages-server.mjs'

const server = process.env.URL ? null : await startPagesServer(0)
const URL = process.env.URL ?? `http://localhost:${server.address().port}/lid-trainer/`
const shots = process.argv[2]
const errors = []
const check = (ok, what) => {
  if (!ok) throw new Error(`FAIL: ${what}`)
  console.log(`ok  ${what}`)
}

const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
// Force the download path for backups (desktop Chrome would otherwise open the OS share sheet).
await context.addInitScript(() => { navigator.canShare = () => false })
const page = await context.newPage()
page.on('console', m => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', e => errors.push(String(e)))
const shot = name => shots && page.screenshot({ path: `${shots}/${name}.png` })
const text = sel => page.locator(sel).first().innerText()
// The app keeps its state in IndexedDB ('lid' database, 'kv' store, key 'lid.v2').
const savedState = () => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('lid')
  open.onsuccess = () => {
    const get = open.result.transaction('kv').objectStore('kv').get('lid.v2')
    get.onsuccess = () => resolve(JSON.parse(get.result))
    get.onerror = reject
  }
  open.onerror = reject
}))
// Two taps a few ms apart where the second lands on whatever button replaced the first: the real double-tap failure.
const doubleTap = sel => page.evaluate(s => { document.querySelector(s).click(); document.querySelector(s).click() }, sel)

await page.goto(URL)
await page.waitForSelector('text=Leben in Deutschland')
check((await text('header')).includes('310 Fragen für Bayern'), 'defaults to Bayern with 310 questions')
{
  const ready = await text('.readiness')
  check(await page.locator('.readiness').isVisible() && /Prüfungsreife/i.test(ready) && /≈\s*\d+\s*von 33/.test(ready) && ready.includes('Noch keine Prüfung simuliert'),
    'home shows the Prüfungsreife card (expected score, no exams yet)')
}
await shot('1-home')

// First launch, then offline: the second launch must boot from the service worker cache alone.
{
  const fresh = await browser.newContext({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true })
  const p = await fresh.newPage()
  await p.goto(URL)
  await p.waitForSelector('text=Leben in Deutschland')
  await p.evaluate(async () => { await navigator.serviceWorker.ready })
  await p.waitForFunction(async () => (await caches.keys()).length > 0 && navigator.serviceWorker.controller !== null)
  await p.waitForTimeout(1500)
  await fresh.setOffline(true)
  const second = await fresh.newPage()
  await second.goto(URL).catch(() => {})
  const booted = await second.waitForSelector('text=Leben in Deutschland', { timeout: 5000 }).then(() => true, () => false)
  check(booted, 'second launch works offline after a single online launch')
  const deep = await fresh.newPage()
  await deep.goto(`${URL}katalog?filter=neu`).catch(() => {})
  const deepBooted = await deep.waitForSelector('#search', { timeout: 5000 }).then(() => true, () => false)
  check(deepBooted && await deep.locator('.chips button.on').innerText() === 'Neu', 'an offline deep link to /katalog boots from the service worker')
  await deep.goto(`${URL}frage/by-3`).catch(() => {})
  const question = await deep.waitForSelector('.question', { timeout: 5000 }).then(() => true, () => false)
  check(question && (await deep.locator('.question .muted').first().innerText()).includes('BY 3'), 'an offline deep link to a never-visited /frage page opens it from the app shell')
  // The English pages are not the app: offline, a never-visited one is not answered with the German shell.
  await deep.goto(`${URL}en/question/21`).catch(() => {})
  check(await deep.locator('[data-action=startLearn], #app').count() === 0, 'an offline English page is never answered with the German app shell')
  await fresh.close()
}

// Lernen: answers are visible from the start, progress is remembered.
await page.click('[data-action=startLearn]')
check(await page.locator('.answer.right').count() === 1, 'learn card shows the correct answer')
check((await text('.question .muted')).includes('Nr. 1'), 'learn starts at question 1')
await shot('2-learn')
for (let i = 0; i < 3; i++) { await page.waitForTimeout(450); await page.click('[data-action=next]') }
await page.waitForTimeout(450)
await doubleTap('[data-action=next]')
await page.click('[data-action=leave]')
check((await text('.overview')).includes('4/310'), 'a double tap on Weiter marks only the shown card as read')
await page.click('[data-action=startLearn]')
check((await text('.question .muted')).includes('Nr. 5'), 'learn resumes at question 5')
await page.click('[data-action=leave]')

// Üben: instant feedback on each card.
await page.click('[data-action=startPractice]')
for (let i = 0; i < 20; i++) {
  await page.waitForTimeout(450)
  await page.locator('[data-action=choose]').first().click()
  check(await page.locator('.answer.right').count() === 1, `practice card ${i + 1} reveals the answer`)
  if (i === 0) await shot('3-practice')
  await page.waitForTimeout(450)
  await page.click('[data-action=next]')
}
check(/\d+\/20/.test(await text('.score')), 'practice ends with a score out of 20')
await page.click('[data-action=leave]')

// Prüfung: 33 questions, timer, submit with confirmation, verdict.
await page.click('[data-action=startExam]')
check(await page.locator('.grid button').count() === 33, 'exam has 33 questions')
check(/^(59|60):\d\d$/.test(await text('#clock')), 'exam clock counts down from 60 minutes')
const stateQuestions = (await savedState()).session.ids.filter(id => id.startsWith('BY-')).length
check(stateQuestions === 3, 'exam includes exactly 3 Bayern questions')
await shot('4-exam')
await page.waitForTimeout(450)
await doubleTap('[data-action=choose]')
check(await page.locator('.grid button.done').count() === 1, 'a double tap in the exam answers only the current question')
for (let i = 1; i < 32; i++) { await page.waitForTimeout(450); await page.locator('[data-action=choose]').first().click() }
await page.click('[data-action=askSubmit]')
check((await text('#confirm')).includes('1 Fragen sind noch offen'), 'submit warns about the unanswered question')
await page.click('[data-action=submit]')
check(/\d+\/33/.test(await text('.score')), 'exam result shows score out of 33')
check(await page.locator('.verdict').count() === 1, 'exam result shows a pass/fail verdict')
await shot('5-result')
await page.click('[data-action=leave]')

// Persistence across reload.
await page.reload()
await page.waitForSelector('text=Letzte Prüfungen')
check(true, 'exam history survives a reload')

// Progress lives in the on-device database (IndexedDB).
check((await savedState()).exams.length > 0, 'progress is stored in IndexedDB')

// Backup: export a file, wipe progress, restore it.
const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=exportBackup]')])
const backupPath = await download.path()
const backup = JSON.parse(await import('node:fs').then(fs => fs.readFileSync(backupPath, 'utf8')))
check(backup.app === 'lid-trainer' && backup.state.exams.length > 0, 'backup file contains the exam history')
await page.evaluate(() => new Promise(resolve => {
  const open = indexedDB.open('lid')
  open.onsuccess = () => {
    const tx = open.result.transaction('kv', 'readwrite')
    tx.objectStore('kv').put(JSON.stringify({ state: 'BY', progress: {}, exams: [], read: {}, session: null }), 'lid.v2')
    tx.oncomplete = resolve
  }
}))
await page.reload()
await page.waitForSelector('text=Leben in Deutschland')
check(await page.locator('text=Letzte Prüfungen').count() === 0, 'progress wiped before restore')
const [badChooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-action=importBackup]')])
await badChooser.setFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') })
await page.waitForSelector('text=keine LiD-Sicherung')
check(true, 'a file that is not a backup is rejected')
await page.click('[data-action=closeConfirm]')
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-action=importBackup]')])
await chooser.setFiles(backupPath)
await page.waitForSelector('text=Fortschritt wiederhergestellt')
await page.click('[data-action=closeConfirm]')
check(await page.locator('text=Letzte Prüfungen').count() === 1, 'restoring the backup brings the exam history back')

// SEO: crawlable text on home only, metadata, English page.
check(await page.locator('#about').isVisible(), 'about text is visible on the home screen')
await page.click('[data-action=startLearn]')
check(await page.locator('#about').isHidden(), 'about text is hidden while studying')
await page.click('[data-action=leave]')
const seo = await page.evaluate(() => ({
  title: document.title,
  description: document.querySelector('meta[name=description]')?.content ?? '',
  ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent)['@type']),
  en: document.querySelector('link[hreflang=en]')?.href ?? '',
}))
check(seo.title.startsWith('Einbürgerungstest üben') && seo.description.length > 100 && seo.ld.includes('WebApplication') && seo.en.endsWith('/en/'), 'German page has title, description, JSON-LD and hreflang')
const en = await context.newPage()
await en.goto(new globalThis.URL('en/', URL).href)
const enSeo = await en.evaluate(() => ({
  lang: document.documentElement.lang, title: document.title,
  ld: [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap(s => JSON.parse(s.textContent)['@graph'].map(x => x['@type'])),
  cta: document.querySelector('a.cta')?.href ?? '',
}))
check(enSeo.lang === 'en' && enSeo.title.startsWith('German Citizenship Test') && enSeo.ld.includes('FAQPage') && enSeo.cta === URL, 'English page has its own metadata, FAQ data and links into the app')
await en.close()

// Appearance: Dunkel/Hell override the system setting, survive a reload, Automatisch follows it again.
{
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  // Measure only once fonts and layout have settled (it once failed right after the preview started).
  await page.waitForSelector('.theme button')
  await page.evaluate(() => document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))))
  const sizes = await page.locator('.theme button').evaluateAll(bs => bs.map(b => [b.offsetWidth, b.offsetHeight]))
  check(sizes.length === 3 && sizes.every(([w, h]) => w === h && w >= 36), `appearance icons are round buttons (width equals height: ${JSON.stringify(sizes)})`)
  await page.emulateMedia({ colorScheme: 'light' })
  const light = await bg()
  await page.click('[data-action=setTheme][data-arg=dark]')
  const dark = await bg()
  check(dark !== light && await page.locator('[data-arg=dark].on').count() === 1, 'Dunkel switches to dark mode')
  await page.reload()
  await page.waitForSelector('text=Leben in Deutschland')
  check(await bg() === dark && await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'dark mode is remembered across a reload')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.click('[data-action=setTheme][data-arg=light]')
  check(await bg() === light, 'Hell stays light even when the phone is dark')
  await page.click('[data-action=setTheme][data-arg=system]')
  check(await bg() === dark, 'Automatisch follows the phone setting')
  await page.emulateMedia({ colorScheme: 'light' })
}

// Images at full quality, zoom.
await page.click('[data-action=browse]')
// Long lists come in pages with arrows; a search starts again at page one.
check((await page.locator('#list .count').innerText()).includes('1–50'), 'the catalog shows the first 50 questions')
check(await page.locator('#list .pager').count() === 2 && await page.locator('.pager [aria-label="Vorherige Seite"]').first().isDisabled(), 'pager arrows top and bottom, back disabled on page one')
const firstQ = await page.locator('#list h3').first().innerText()
await page.locator('#list > .pager [aria-label="Nächste Seite"]').click()
check((await page.locator('#list .count').innerText()).includes('51–100') && await page.locator('#list h3').first().innerText() !== firstQ, 'the next arrow shows the next 50')
check(await page.evaluate(() => document.querySelector('#list').getBoundingClientRect().top >= 0), 'the new page starts in view')
await page.locator('.list-head [aria-label="Vorherige Seite"]').click()
check(await page.locator('#list h3').first().innerText() === firstQ, 'the back arrow returns to page one')
check(!(await page.locator('#list').innerText()).includes('weitere'), 'no more "narrow the search" dead end')
await page.fill('#search', 'Wappen')
await page.waitForFunction(() => [...document.querySelectorAll('#list img')].every(i => i.complete && i.naturalWidth > 0))
check(await page.locator('#list img').count() >= 8, 'coat-of-arms images load in the catalog')
const zoomTarget = page.locator('#list div.answer img').first()
await zoomTarget.click()
check(await page.locator('#zoom').isVisible(), 'tapping an image opens the zoom view')
await shot('6-zoom')
await page.click('#zoom img')
check(await page.locator('#zoom.full').count() === 1, 'second tap shows the image at full size')
await page.click('#zoom', { position: { x: 5, y: 5 } })

// Offline: service worker serves everything.
await page.evaluate(() => navigator.serviceWorker.ready)
await page.reload()
await page.evaluate(async () => {
  const keys = await caches.keys()
  const cache = await caches.open(keys[0])
  const { questions } = await (await cache.match('data/questions.json')).json()
  for (const src of questions.flatMap(q => q.img)) if (!(await cache.match(src))) throw new Error(`not cached: ${src}`)
})
check(true, 'all 100 images are precached')
await context.setOffline(true)
await page.reload()
await page.waitForSelector('#search')
check(await page.inputValue('#search') === 'Wappen' && new globalThis.URL(page.url()).search === '?suche=Wappen', 'a reload (offline) keeps the catalog and its search')
await page.goto(URL)
await page.waitForSelector('text=Leben in Deutschland')
check((await text('header')).includes('310'), 'app works offline')

// Clean URLs: deep links, the URL following the screen without extra history entries, back and forward.
{
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true })
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(String(e)))
  const root = new globalThis.URL(URL).pathname
  const path = () => { const u = new globalThis.URL(p.url()); return u.pathname + u.search }
  const count = () => p.locator('#list .count').innerText()
  const settle = () => p.waitForTimeout(350)
  const home = async () => (await p.locator('[data-action=startLearn]').count()) === 1 && path() === root

  await p.goto(`${URL}katalog?seite=2&filter=neu`)
  await p.waitForSelector('#search')
  check((await count()).includes('51–100') && await p.locator('.chips button.on').innerText() === 'Neu', 'deep link /katalog?seite=2&filter=neu opens page 2 of Neu')
  await p.click('.topbar [data-action=leave]')
  await settle()
  check(await home(), 'X on a deep-linked catalog goes home, the URL is the root')

  // A new start, so the catalog opens with its defaults (within a visit it keeps its search and page).
  await p.goto(URL)
  await p.click('[data-action=browse]')
  await settle()
  check(path() === `${root}katalog`, 'opening the catalog sets /katalog')
  const entries = await p.evaluate(() => history.length)
  await p.fill('#search', 'Wappen')
  await p.waitForFunction(() => location.search === '?suche=Wappen', null, { timeout: 3000 }).catch(() => {})
  check(path() === `${root}katalog?suche=Wappen` && await p.evaluate(() => history.length) === entries, 'typing in search updates ?suche= without adding history entries')
  await p.fill('#search', '')
  await p.waitForFunction(() => location.search === '', null, { timeout: 3000 }).catch(() => {})
  await p.locator('#list > .pager [aria-label="Nächste Seite"]').click()
  check(path() === `${root}katalog?seite=2` && await p.evaluate(() => history.length) === entries, 'a page turn updates ?seite= in place')
  await p.locator('#list a.qlink').first().click()
  await settle()
  check(path() === `${root}frage/51` && (await p.locator('.question .muted').first().innerText()).includes('Nr. 51'), '"Nr. 51" in the catalog opens /frage/51')
  await p.goBack()
  await settle()
  check(path() === `${root}katalog?seite=2` && (await count()).includes('51–100'), 'back from a question returns to the same catalog page')
  await p.goBack()
  await settle()
  check(await home(), 'back from the catalog goes home, the URL is the root')
  await p.goForward()
  await settle()
  check(path() === `${root}katalog?seite=2` && (await count()).includes('51–100'), 'forward reopens the catalog with its params')
  await p.goForward()
  await settle()
  check(path() === `${root}frage/51` && await p.locator('.topbar [aria-label="Zurück"]').count() === 1, 'forward again reopens the question over the catalog')
  await p.click('.topbar [data-action=leave]')
  await settle()
  check(path() === `${root}katalog?seite=2`, 'its back arrow returns to the catalog')
  await p.locator('#list a.qlink').first().click()
  await settle()
  await p.reload()
  await p.waitForSelector('.question')
  await p.click('.topbar [data-action=leave]')
  await settle()
  check(path() === `${root}katalog?seite=2` && (await count()).includes('51–100'), 'after reloading a question, its back arrow still returns to the same catalog page')
  {
    const link = await p.locator('#list a.qlink').first().boundingBox()
    const hit = (x, y) => p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('a.qlink') !== null, [x, y])
    check(await hit(link.x - 6, link.y + link.height / 2) && await hit(link.x + link.width + 6, link.y + link.height / 2) && link.height >= 36,
      'the "Nr." link has a thumb-sized hit area beyond its text')
  }
  await p.click('.chips button:has-text("Neu")')
  await p.locator('#list > .pager [aria-label="Nächste Seite"]').click()
  await p.locator('#list a.qlink').first().click()
  await settle()
  await p.reload()
  await p.waitForSelector('.question')
  await p.goBack()
  await settle()
  check(path() === `${root}katalog?filter=neu&seite=2` && (await count()).includes('51–100') && await p.locator('.chips button.on').innerText() === 'Neu',
    'after reloading a question, browser back returns to the catalog with its filter and page')
  await p.goForward()
  await settle()
  await p.goBack()
  await settle()
  check(path() === `${root}katalog?filter=neu&seite=2`, '… and that entry keeps its URL for later')
  await p.locator('#list a.qlink').first().click()
  await settle()
  await p.evaluate(() => history.go(-2))
  await settle()
  check(await home(), 'jumping back two entries from a question over the catalog lands home at the root')
  await p.goto(`${URL}katalog?seite=999`)
  await p.waitForSelector('#search')
  await settle()
  check(path() === `${root}katalog?seite=7` && (await p.locator('#list .pager span').first().innerText()) === 'Seite 7 von 7', 'an out-of-range ?seite= shows the last page and says so in the URL')
  await p.keyboard.press('ArrowLeft')
  await settle()
  check(path() === `${root}katalog?seite=6` && (await count()).includes('251–300'), 'the first page turn back from there moves one page')
  await p.goto('about:blank')
  await p.goto(`${URL}katalog?filter=neu&seite=2`)
  await p.waitForSelector('#search')
  await p.goBack()
  await p.goForward()
  await p.waitForSelector('#search', { timeout: 5000 }).catch(() => {})
  await settle()
  check(path() === `${root}katalog?filter=neu&seite=2` && (await count()).includes('51–100'), 'going forward onto a cold deep link reopens what its URL names')
  await p.goto(`${URL}frage/21`)
  await p.waitForSelector('.question')
  await p.click('.question h1, .question h2, .question h3')
  await p.reload()
  await p.waitForSelector('.question')
  await p.goBack()
  await p.waitForSelector('[data-action=startLearn]', { timeout: 5000 }).catch(() => {})
  await settle()
  check(await home(), 'after a tap on a cold deep link, its entry below is home: reload then back lands on /')

  await p.goto(`${URL}frage/by-3`)
  await p.waitForSelector('.question')
  check((await p.locator('.question .muted').first().innerText()).includes('BY 3') && await p.locator('.answer.right').count() === 1, 'deep link /frage/by-3 shows that question with its answer')
  await p.click('.topbar [data-action=leave]')
  await settle()
  check(await home(), 'X on a deep-linked question goes home')

  await p.goto(`${URL}gibt-es-nicht`)
  await p.waitForSelector('[data-action=startLearn]')
  check(await home(), 'an unknown path shows home and becomes the root')
  await p.goto(`${URL}pruefung/3`)
  await p.waitForSelector('[data-action=startLearn]')
  check(await home(), '/pruefung/3 without an exam goes home')

  await p.click('[data-action=startLearn]')
  for (let i = 0; i < 2; i++) { await p.waitForTimeout(450); await p.click('[data-action=next]') }
  await settle()
  check(path() === `${root}lernen/3`, 'the learn URL names the current question (/lernen/3)')
  await p.reload()
  await p.waitForSelector('.question')
  check(path() === `${root}lernen/3` && (await p.locator('.question .muted').first().innerText()).includes('Nr. 3'), 'a reload mid-learn keeps /lernen/3 and the same card')
  await p.goto(`${URL}lernen/57`)
  await p.waitForSelector('.question')
  check((await p.locator('.question .muted').first().innerText()).includes('Nr. 57') && (await p.locator('.topbar .right').innerText()).startsWith('57 /'), 'deep link /lernen/57 opens Lernen at question 57')
  await p.waitForTimeout(450)
  await p.click('[data-action=next]')
  await settle()
  check(path() === `${root}lernen/58`, 'moving on replaces the URL with /lernen/58')
  await ctx.close()
}

// Study features: Merken, Gemerkt filter, Gemerkte üben, Bundesland-Fragen, jump to a number, Verlauf.
{
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true })
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(String(e)))
  const root = new globalThis.URL(URL).pathname
  const path = () => { const u = new globalThis.URL(p.url()); return u.pathname + u.search }
  const settle = () => p.waitForTimeout(350)
  const saved = () => p.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('lid')
    open.onsuccess = () => {
      const get = open.result.transaction('kv').objectStore('kv').get('lid.v2')
      get.onsuccess = () => resolve(JSON.parse(get.result))
      get.onerror = reject
    }
  }))
  await p.goto(URL)
  await p.waitForSelector('.readiness')
  check(await p.locator('[data-action=startMarked]').count() === 0, 'no "Gemerkte üben" before anything is marked')

  await p.click('[data-action=startLearn]')
  await settle()
  const learnId = await p.locator('#app .question').getAttribute('data-id')
  await p.click('.question .mark-toggle')
  check(await p.locator('.question .mark-toggle').getAttribute('aria-pressed') === 'true' && learnId in (await saved()).marked, 'Merken on a learn card bookmarks the question (aria-pressed, saved)')
  await p.click('.topbar [data-action=leave]')
  await settle()
  await p.click('[data-action=browse]')
  await p.click('.chips button:has-text("Gemerkt")')
  await settle()
  check(path() === `${root}katalog?filter=gemerkt` && (await p.locator('#list .count').innerText()).startsWith('1 Frage')
    && await p.locator('#list .question').first().getAttribute('data-id') === learnId, 'the „Gemerkt“ chip lists the bookmarked question, URL filter=gemerkt')
  await p.click('.chips button:has-text("Alle")')
  await p.fill('#search', '21')
  check((await p.locator('#list .question .muted').first().innerText()).startsWith('Nr. 21'), 'typing a number shows that question first')
  await p.press('#search', 'Enter')
  await settle()
  check(path() === `${root}frage/21` && (await p.locator('.question .muted').first().innerText()).includes('Nr. 21'), 'search "21" + Enter opens /frage/21')
  await p.goBack()
  await settle()
  check(path() === `${root}katalog?suche=21`, 'back from it returns to the catalog search')
  await p.goBack()
  await settle()

  await p.click('[data-action=startMarked]')
  await settle()
  check((await p.locator('.topbar .right').innerText()).endsWith('1 / 1') && path() === `${root}ueben/1`, '"Gemerkte üben" practises the bookmarked questions')
  await p.click('.topbar [data-action=leave]')
  await settle()
  await p.click('[data-action=startState]')
  await settle()
  const stateIds = (await saved()).session.ids
  check(stateIds.length === 10 && stateIds.every(id => id.startsWith('BY-')) && (await p.locator('.topbar .right').innerText()).endsWith('1 / 10'),
    '"Bundesland-Fragen" starts a practice of all 10 Bayern questions')
  await p.click('.topbar [data-action=leave]')
  await settle()

  await p.click('[data-action=startExam]')
  await settle()
  check(await p.locator('.question .mark-toggle').count() === 0, 'the exam has no Merken switch')
  await p.locator('[data-action=choose]').first().click()
  await p.click('[data-action=askSubmit]')
  await p.click('[data-action=submit]')
  await p.waitForSelector('.score')
  await p.click('[data-action=leave]')
  await settle()
  check(await p.locator('.readiness svg.trend').count() === 1, 'after an exam the Prüfungsreife card shows its score line')
  await p.click('a.more')
  await settle()
  check(path() === `${root}verlauf` && await p.locator('.history li').count() === 1 && await p.locator('.chart svg.trend').count() === 1, '„Alle anzeigen“ opens /verlauf with the exam and its chart')
  {
    const odds = await p.locator('.chart .odds').innerText()
    check(odds.includes('Letzte Prüfung') && !odds.includes('letzten 1'), '/verlauf with one exam says „Letzte Prüfung“, not „Schnitt der letzten 1“')
  }
  await p.goBack()
  await settle()
  check(await p.locator('[data-action=startLearn]').count() === 1 && path() === root, 'back from /verlauf returns home')
  await p.goto(`${URL}verlauf`)
  await p.waitForSelector('.chart')
  await p.click('.topbar [data-action=leave]')
  await settle()
  check(await p.locator('[data-action=startLearn]').count() === 1 && path() === root, 'X on a deep-linked /verlauf goes home')
  await ctx.close()
}

// Touch navigation, as on the iPhone home-screen app: swipe between cards, swipe in from the edge to close,
// swipe a zoomed image down. Real touch input through the DevTools protocol, so the page sees genuine pointer events.
{
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(String(e)))
  const cdp = await ctx.newCDPSession(p)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const swipe = async (x0, y0, x1, y1, steps = 8) => {
    await touch('touchStart', x0, y0)
    for (let i = 1; i <= steps; i++) { await touch('touchMove', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await p.waitForTimeout(16) }
    await touch('touchEnd')
    await p.waitForTimeout(500)
  }
  const nr = async () => (await p.locator('.question .muted').first().innerText()).match(/Nr\. (\d+)/)?.[1]
  await p.goto(URL)
  await p.waitForSelector('text=Leben in Deutschland')
  await p.click('[data-action=startLearn]')
  await p.waitForTimeout(450)
  const first = await nr()
  await swipe(330, 500, 80, 505)
  const second = await nr()
  check(Number(second) === Number(first) + 1, 'swiping the learn card left shows the next question')
  await swipe(100, 500, 360, 505)
  check(await nr() === first, 'swiping right goes back to the previous question')
  await swipe(330, 500, 300, 700)
  check(await nr() === first, 'a vertical drag scrolls and does not change the card')
  await swipe(3, 500, 300, 505)
  check(await nr() === first, 'a swipe from the left edge is left to the system back gesture')
  await p.goBack()
  await p.waitForTimeout(300)
  check(await p.locator('[data-action=startLearn]').count() === 1, 'going back (iOS edge swipe, Android, browser) closes the session')
  await p.click('[data-action=startPractice]')
  await p.waitForTimeout(450)
  const before = await p.locator('.topbar .right').innerText()
  await swipe(330, 500, 80, 505)
  check(await p.locator('.topbar .right').innerText() === before, 'an unanswered practice card does not swipe away')
  await p.goBack()
  await p.waitForTimeout(300)
  check(await p.locator('[data-action=startPractice]').count() === 1, 'the back button closes the session')
  await p.click('[data-action=browse]')
  await p.fill('#search', 'Wappen')
  await p.locator('#list div.answer img').first().click()
  check(await p.locator('#zoom').isVisible(), 'zoom opens')
  await swipe(215, 400, 215, 650)
  check(await p.locator('#zoom').isHidden() && await p.locator('#search').count() === 1, 'swiping a zoomed image down closes only the zoom')
  await p.locator('#list div.answer img').first().click()
  await p.goBack()
  await p.waitForTimeout(300)
  check(await p.locator('#zoom').isHidden() && await p.locator('#search').count() === 1, 'back closes the zoom first, then the catalog stays')
  await p.goBack()
  await p.waitForTimeout(300)
  check(await p.locator('[data-action=browse]').count() === 1, 'back again closes the catalog')
  // The catalog list turns pages with a sideways swipe; up and down stays scrolling.
  await p.click('[data-action=browse]')
  await p.fill('#search', '')
  await p.waitForTimeout(400)
  const range = () => p.locator('#list .count').innerText()
  await swipe(330, 600, 80, 605)
  check((await range()).includes('51–100') && new globalThis.URL(p.url()).search === '?seite=2', 'swiping the catalog list left turns to the next page')
  await swipe(100, 600, 360, 605)
  check((await range()).includes('1–50'), 'swiping right turns back')
  await swipe(100, 600, 360, 605)
  check((await range()).includes('1–50'), 'on the first page a right swipe only stretches')
  const top = await p.evaluate(() => scrollY)
  await swipe(215, 700, 220, 300, 12)
  check(await p.evaluate(() => scrollY) > top + 100 && (await range()).includes('1–50'), 'a vertical drag on the list scrolls and keeps the page')
  await p.goBack()
  await p.waitForTimeout(300)
  // A dialog has its own back step: back closes the submit dialog, the exam stays and back still works after.
  await p.click('[data-action=startExam]')
  await p.waitForTimeout(450)
  await p.locator('[data-action=choose]').first().click()
  await p.click('[data-action=askSubmit]')
  await p.goBack()
  await p.waitForTimeout(300)
  check(await p.locator('#confirm .confirm').count() === 0 && await p.locator('.grid').count() === 1, 'back closes the submit dialog and keeps the exam')
  await p.goBack()
  await p.waitForTimeout(300)
  check(await p.locator('text=Prüfung abbrechen?').count() === 1, 'back again asks before leaving the exam')
  await p.click('[data-action=leaveNow]')
  // Desktop keys.
  await p.click('[data-action=startLearn]')
  const k1 = await nr()
  await p.keyboard.press('ArrowRight')
  const k2 = await nr()
  await p.keyboard.press('ArrowLeft')
  check(Number(k2) === Number(k1) + 1 && await nr() === k1, 'arrow keys move between cards')
  await p.keyboard.press('Escape')
  check(await p.locator('[data-action=startLearn]').count() === 1, 'Esc closes the session')
  await ctx.close()
}

// Desktop with mouse and keyboard, and a landscape phone.
for (const vp of [{ width: 1280, height: 800 }, { width: 932, height: 430, isMobile: true, hasTouch: true }]) {
  const touchy = vp.hasTouch === true
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile ?? false, hasTouch: touchy })
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(String(e)))
  const where = `${vp.width}x${vp.height}`
  const overflow = () => p.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  await p.goto(URL)
  await p.waitForSelector('text=Leben in Deutschland')
  check(!(await overflow()), `${where}: home has no sideways scroll`)
  await p.click('[data-action=startExam]')
  check(!(await overflow()), `${where}: exam has no sideways scroll`)
  if (touchy) {
    const h = await p.locator('.grid button').first().evaluate(b => b.getBoundingClientRect().height)
    const answer = await p.locator('button.answer').first().boundingBox()
    check(h >= 32 && answer.y + answer.height < vp.height, `${where}: the first answer is visible above the dock`)
  } else {
    check(await p.locator('.kbd-hint').isVisible(), `${where}: keyboard shortcuts are shown with a mouse`)
    await p.keyboard.press('b')
    check(await p.locator('.grid button.done').count() === 1, `${where}: a letter key answers`)
    await p.keyboard.press('ArrowLeft')
    check(await p.evaluate(() => document.activeElement?.matches('button.answer') === true), `${where}: after moving, focus is on an answer, not the close button`)
    await p.keyboard.press('ArrowRight')
    await p.keyboard.press('Enter')
    check(await p.locator('.grid').count() === 1, `${where}: Enter after a key move never leaves the exam`)
    await p.keyboard.press('Escape')
    await p.click('[data-action=leaveNow]')
    await p.click('[data-action=browse]')
    await p.fill('#search', 'Wappen')
    await p.locator('#list div.answer img').first().click()
    await p.keyboard.press('Escape')
    check(await p.locator('#zoom').isHidden() && await p.locator('#search').count() === 1, `${where}: Esc closes the zoom, the catalog stays`)
    await p.locator('#list div.answer img').first().click()
    await p.click('.zoom-close')
    check(await p.locator('#zoom').isHidden(), `${where}: the zoom has a close button`)
    await p.click('.topbar [data-action=leave]')
    await p.click('[data-action=startLearn]')
    await p.keyboard.press('m')
    check(await p.locator('.question .mark-toggle').getAttribute('aria-pressed') === 'true', `${where}: M marks the learn card`)
    await p.keyboard.press('b')
    check(await p.locator('.question .mark-toggle').getAttribute('aria-pressed') === 'false', `${where}: B on a learn card toggles it back`)
    await p.keyboard.press('Tab')
    await p.focus('.question .mark-toggle')
    await p.keyboard.press(' ')
    check(await p.locator('.question .mark-toggle').getAttribute('aria-pressed') === 'true'
      && await p.evaluate(() => document.activeElement?.matches('.question .mark-toggle') === true), `${where}: Space on Merken keeps focus on the switch`)
    await p.keyboard.press('Enter')
    check(await p.locator('.question .mark-toggle').getAttribute('aria-pressed') === 'false'
      && await p.evaluate(() => document.activeElement?.matches('.question .mark-toggle') === true), `${where}: Enter on Merken toggles it back and keeps focus`)
  }
  await ctx.close()
}
{
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true })
  const p = await ctx.newPage()
  await p.goto(URL)
  await p.click('[data-action=startExam]')
  check(await p.locator('.kbd-hint').isHidden(), 'phones do not show keyboard shortcuts')
  const h = await p.locator('.grid button').first().evaluate(b => b.getBoundingClientRect().height)
  check(h >= 40, `exam number buttons are thumb-sized on touch (${h}px + hit area)`)
  await ctx.close()
}

// Prerendered pages: search engines and visitors from a search get the content in the HTML itself; the app takes
// the page over without moving anything, and the Bundesland page's button starts the app with that state.
{
  const noJs = await browser.newContext({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true, javaScriptEnabled: false })
  const p = await noJs.newPage()
  const res = await p.goto(`${URL}frage/21`)
  check(res.status() === 200 && await p.locator('h1').innerText() === 'Welches ist das Wappen der Bundesrepublik Deutschland?'
    && await p.locator('.answer.right').count() === 1 && await p.locator('.explain p').first().isVisible()
    && (await p.title()).startsWith('Frage 21:'), '/frage/21 without JavaScript: the question, its answer and the explanation are in the page')
  await p.goto(`${URL}bundesland/bayern`)
  check(await p.locator('h1').innerText() === 'Einbürgerungstest Bayern: alle 310 Fragen' && await p.locator('.question').count() === 10,
    '/bundesland/bayern without JavaScript: all 10 Bayern questions')
  await p.goto(`${URL}katalog`)
  check(await p.locator('.qlist li').count() === 460, '/katalog without JavaScript: all 460 questions as links')
  await noJs.close()

  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
  // Layout shifts and the largest paint from the very first frame, before the app runs.
  await ctx.addInitScript(() => {
    window.__cls = 0
    window.__lcp = 0
    new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value }).observe({ type: 'layout-shift', buffered: true })
    new PerformanceObserver(l => { window.__lcp += l.getEntries().length }).observe({ type: 'largest-contentful-paint', buffered: true })
  })
  const p2 = await ctx.newPage()
  const pageErrors = []
  p2.on('console', m => m.type() === 'error' && !/status of 404/.test(m.text()) && pageErrors.push(m.text()))
  p2.on('pageerror', e => pageErrors.push(String(e)))
  const root = new globalThis.URL(URL).pathname
  const path = () => { const u = new globalThis.URL(p2.url()); return u.pathname + u.search }
  const takenOver = () => p2.waitForFunction(() => !document.querySelector('#app[data-prerendered]') && document.querySelector('#app')?.dataset.screen !== undefined)
  const settle = () => p2.waitForTimeout(400)

  await p2.goto(`${URL}frage/21`)
  await takenOver()
  await settle()
  const vitals = await p2.evaluate(() => ({ cls: window.__cls, lcp: window.__lcp }))
  check(vitals.cls < 0.02 && vitals.lcp === 1, `the app takes over /frage/21 without layout shift (CLS ${vitals.cls.toFixed(4)}) or a second largest paint (${vitals.lcp})`)
  check(await p2.locator('h1').innerText() === 'Welches ist das Wappen der Bundesrepublik Deutschland?' && await p2.locator('.explain').count() === 1
    && path() === `${root}frage/21`, 'after the take-over the question page is unchanged, explanation included')
  await p2.click('.question .mark-toggle')
  check(await p2.locator('.question .mark-toggle').getAttribute('aria-pressed') === 'true', 'Merken works on a prerendered question page')
  await p2.click('.topbar [data-action=leave]')
  await settle()
  check(await p2.locator('[data-action=startLearn]').count() === 1 && path() === root && (await p2.title()).startsWith('Einbürgerungstest üben'),
    'X on a prerendered question page goes home, with the app\'s title (not the question\'s)')
  await p2.goto(`${URL}frage/21`)
  await takenOver()
  await p2.click('a[rel=next]')
  await p2.waitForURL(/frage\/22$/)
  await takenOver()
  check((await p2.locator('.question .muted').first().innerText()).includes('Nr. 22'), '„Nr. 22 →“ opens the next question page')
  await p2.goBack()
  await takenOver()
  check(path() === `${root}frage/21` && (await p2.locator('h1').innerText()).startsWith('Welches ist das Wappen'), 'back returns to the question before')
  await p2.click('.question .mark-toggle')
  await p2.goBack()
  await settle()
  check(await p2.locator('[data-action=startLearn]').count() === 1 && path() === root, 'after a tap on a prerendered question, back goes home')

  // A visitor who chose another state taps „Mit Bayern üben“.
  await p2.selectOption('select[data-change=setState]', 'BE')
  check((await p2.locator('header').first().innerText()).includes('Berlin'), 'state set to Berlin before the Bayern page')
  const hub = await p2.goto(`${URL}bundesland/bayern`)
  await takenOver()
  await settle()
  check(hub.status() === 200 && await p2.locator('#app[data-screen=static] h1').innerText() === 'Einbürgerungstest Bayern: alle 310 Fragen'
    && await p2.evaluate(() => window.__cls) < 0.02, '/bundesland/bayern stays as served once the app runs')
  await p2.click('.cta a.button')
  await p2.waitForSelector('[data-action=startLearn]')
  await settle()
  check((await p2.locator('header').first().innerText()).includes('310 Fragen für Bayern') && path() === root, '„Mit Bayern üben“ opens the app with Bayern chosen, at /')

  const thema = await p2.goto(`${URL}thema/geschichte`)
  await takenOver()
  check(thema.status() === 200 && (await p2.locator('h1').innerText()).startsWith('Geschichte:') && await p2.locator('.qlist li').count() > 30,
    '/thema/geschichte lists its questions with answers')
  await p2.goto(`${URL}katalog`)
  await takenOver()
  check(await p2.locator('#app[data-screen=static] .qlist li').count() === 460, 'a first visit to /katalog shows the full list')
  await p2.click('[data-action=browse]')
  await settle()
  check(await p2.locator('#search').count() === 1 && path() === `${root}katalog`, 'its button opens the app catalog')
  await p2.goBack()
  await settle()
  check(await p2.locator('[data-action=startLearn]').count() === 1 && path() === root, 'back from there goes home')

  // English twins: static pages in English, no app; the German app never takes them over.
  const enQ = await p2.goto(`${URL}en/question/21`)
  await settle()
  const enQuestion = await p2.evaluate(() => ({
    lang: document.documentElement.lang,
    h1: document.querySelector('h1')?.textContent,
    answer: document.querySelector('.answer-line')?.textContent ?? '',
    de: document.querySelector('link[hreflang=de]')?.getAttribute('href'),
    ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent)['@type']),
    app: document.querySelector('#app, script[type=module]') !== null,
    cls: window.__cls,
  }))
  check(enQ.status() === 200 && enQuestion.lang === 'en' && enQuestion.h1 === 'Which is the coat of arms of the Federal Republic of Germany?'
    && enQuestion.answer.includes('Image 1') && enQuestion.de?.endsWith('/lid-trainer/frage/21') && enQuestion.ld.includes('Quiz')
    && enQuestion.ld.includes('BreadcrumbList') && !enQuestion.app && path() === `${root}en/question/21` && enQuestion.cls < 0.02,
  '/en/question/21: the English question with its answer, Flashcard data and its German twin, no app, no layout shift')
  await p2.click('a[rel=next]')
  await p2.waitForURL(/en\/question\/22$/)
  check((await p2.locator('h1').innerText()) === 'What form of state does Germany have?', 'its next link opens the English question 22')
  await p2.goto(`${URL}en/`)
  await p2.click('a[href="catalog"]')
  await p2.waitForURL(/en\/catalog$/)
  check(await p2.locator('.qlist a[href^="en/question/"]').count() === 460, 'the English home links the English catalog with all 460 questions')
  await p2.goto(`${URL}en/`)
  await p2.click('a[href="state/hessen"]')
  await p2.waitForURL(/en\/state\/hessen$/)
  check(await p2.locator('article.question').count() === 10 && (await p2.locator('h1').innerText()).includes('Hesse (Hessen)'), '/en/state/hessen shows the 10 Hessen questions in English')
  await p2.click('a.cta')
  await p2.waitForSelector('[data-action=startLearn]')
  await settle()
  check((await p2.locator('header').first().innerText()).includes('Hessen') && path() === root, 'its button starts the app with Hessen chosen')
  const missing = await p2.goto(`${URL}gibt-es-nicht`)
  await p2.waitForSelector('[data-action=startLearn]')
  check(missing.status() === 404 && path() === root, 'an unknown path answers 404 (as on GitHub Pages) and the app shows home')
  const deep = await p2.goto(`${URL}lernen/57`)
  await p2.waitForSelector('.question')
  check(deep.status() === 404 && await p2.evaluate(() => document.querySelector('meta[name=robots]')?.content) === 'noindex'
    && (await p2.locator('.question .muted').first().innerText()).includes('Nr. 57'), '/lernen/57 is served by 404.html (noindex) and opens Lernen there')
  const appRoute = await p2.goto(`${URL}verlauf`)
  check(appRoute.status() === 200 && await p2.evaluate(() => document.querySelector('meta[name=robots]')?.content) === 'noindex', '/verlauf is served (200) but noindex')
  const dir = await p2.goto(`${URL}en`)
  check(dir.status() === 200 && path() === `${root}en/` && dir.request().redirectedFrom() !== null, '/en redirects to /en/ like GitHub Pages')
  check(pageErrors.length === 0, `no console errors on the prerendered pages ${pageErrors.length ? JSON.stringify(pageErrors) : ''}`)
  await ctx.close()
}

// Served pages on a slow line, a running exam under a Bundesland link, and phone-width layout.
{
  // Service workers blocked, so the routes below see every data request.
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
  const p = await ctx.newPage()
  const gate = pattern => {
    let open
    const opened = new Promise(r => { open = r })
    // Once opened, later requests pass straight through.
    return ctx.route(pattern, async route => { await opened; await route.continue() }).then(() => () => open())
  }
  const settle = () => p.waitForTimeout(400)

  // The explanations come late: the app takes the page over without them, taps work, the served explanation stays.
  const releaseExplain = await gate('**/data/explain.json')
  await p.goto(`${URL}frage/21`)
  await p.waitForFunction(() => !document.querySelector('#app[data-prerendered]'))
  await p.click('.question .mark-toggle')
  check(await p.locator('.question .mark-toggle').getAttribute('aria-pressed') === 'true' && await p.locator('.explain').count() === 1
    && (await p.title()).startsWith('Frage 21:'), 'a prerendered question answers taps before its explanations have loaded, and keeps the explanation')
  await releaseExplain()
  await settle()
  check(await p.locator('.explain').count() === 1 && await p.locator('.question .mark-toggle').getAttribute('aria-pressed') === 'true',
    '… and once they arrive the page is the app\'s, Merken kept')

  // /katalog?… is the app's catalog: the served full list never shows, and the catalog opens at the top.
  const releaseQuestions = await gate('**/data/questions.json')
  await p.goto(`${URL}katalog?suche=Wappen`, { waitUntil: 'domcontentloaded' })
  check(await p.locator('#app h1').isHidden(), 'a cold /katalog?suche=… does not flash the full list while the questions load')
  await releaseQuestions()
  await p.waitForSelector('#search')
  check(await p.inputValue('#search') === 'Wappen' && await p.evaluate(() => scrollY) === 0 && await p.locator('.qlist').count() === 0,
    '… then shows the app\'s catalog with that search, from the top')

  // A Bundesland link never changes the Bundesland under an exam in progress.
  await p.goto(URL)
  await p.selectOption('select[data-change=setState]', 'BY')
  await p.click('[data-action=startExam]')
  await p.click('.answer >> nth=0')
  await p.goto(`${URL}bundesland/hessen`)
  await p.waitForFunction(() => !document.querySelector('#app[data-prerendered]'))
  await p.click('.cta a.button')
  await p.waitForSelector('.grid')
  await settle()
  const kept = await p.evaluate(() => new Promise(done => {
    const open = indexedDB.open('lid')
    open.onsuccess = () => { const get = open.result.transaction('kv').objectStore('kv').get('lid.v2'); get.onsuccess = () => done(JSON.parse(get.result).state) }
  }))
  check(kept === 'BY' && (await p.locator('.confirm[role=status]').innerText()).includes('Hessen'),
    '„Mit Hessen üben“ during a Bayern exam keeps the exam and Bayern, and says so')
  await ctx.close()

  // iPhone width: nothing scrolls sideways (long German compounds, pictures, answers).
  const narrow = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' })
  const n = await narrow.newPage()
  for (const at of ['bundesland/thueringen', 'fragen-pdf', 'frage/th-9', 'frage/128', 'en/question/150', 'en/question/55', 'en/state/schleswig-holstein']) {
    await n.goto(`${URL}${at}`)
    await n.waitForTimeout(300)
    const width = await n.evaluate(() => document.documentElement.scrollWidth)
    check(width <= 390, `/${at} fits a 390px phone (scrollWidth ${width})`)
  }
  await n.goto(`${URL}en/question/21`)
  const behind = await n.evaluate(() => getComputedStyle(document.querySelector('ol.answers.pictures img')).backgroundColor)
  check(behind !== 'rgba(0, 0, 0, 0)', `dark mode: English picture answers sit on a light ground (${behind})`)
  await narrow.close()
}

// Printable PDFs: home and the catalog link your Bundesland's, /fragen-pdf lists all 16, and the service worker
// leaves them to the network (never cached, never answered with the app shell).
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await ctx.addInitScript(() => {
    window.__cls = 0
    new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value }).observe({ type: 'layout-shift', buffered: true })
  })
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(String(e)))
  const pdfLink = async () => {
    const a = p.locator('#app .pdf-link a')
    return { text: await a.innerText(), href: await a.getAttribute('href'), target: await a.getAttribute('target'), count: await a.count() }
  }
  await p.goto(URL)
  await p.waitForSelector('[data-action=startLearn]')
  const home = await pdfLink()
  check(home.count === 1 && home.text === 'Alle 310 Fragen als PDF (Bayern)' && home.href === 'pdf/einbuergerungstest-bayern.pdf' && home.target === '_blank',
    'home links the Bayern PDF, in a new window')
  await p.evaluate(() => navigator.serviceWorker.ready)
  await p.waitForFunction(() => navigator.serviceWorker.controller !== null)
  const got = await p.evaluate(async href => {
    const r = await fetch(href)
    const bytes = new Uint8Array(await r.arrayBuffer())
    return { status: r.status, type: r.headers.get('content-type'), head: String.fromCharCode(...bytes.slice(0, 5)), size: bytes.length }
  }, home.href)
  check(got.status === 200 && got.type === 'application/pdf' && got.head === '%PDF-' && got.size > 100_000 && got.size < 8_000_000,
    `the Bayern PDF is served as a PDF (${(got.size / 1024 / 1024).toFixed(1)} MB)`)
  const cached = await p.evaluate(async () => {
    const urls = []
    for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys()) urls.push(r.url)
    return urls
  })
  check(cached.length > 0 && !cached.some(u => u.endsWith('.pdf')), 'the service worker neither precaches nor keeps a PDF')
  await p.selectOption('select[data-change=setState]', 'HE')
  check((await pdfLink()).href === 'pdf/einbuergerungstest-hessen.pdf', 'choosing Hessen links the Hessen PDF')
  await p.click('[data-action=browse]')
  await p.waitForSelector('#search')
  const fromCatalog = await pdfLink()
  check(fromCatalog.text === 'Alle 310 Fragen als PDF (Hessen)' && fromCatalog.href === 'pdf/einbuergerungstest-hessen.pdf', 'the catalog links the Hessen PDF too')

  const hub = await p.goto(`${URL}fragen-pdf`)
  await p.waitForFunction(() => !document.querySelector('#app[data-prerendered]') && document.querySelector('#app')?.dataset.screen !== undefined)
  await p.waitForTimeout(400)
  const listed = await p.$$eval('#app[data-screen=static] .pdf-list a', as => as.map(a => a.getAttribute('href')))
  check(hub.status() === 200 && listed.length === 16 && listed.every(h => /^pdf\/einbuergerungstest-[a-z-]+\.pdf$/.test(h))
    && (await p.locator('h1').innerText()) === 'Einbürgerungstest: alle Fragen als PDF', '/fragen-pdf stays as served and lists the 16 PDFs')
  check(await p.evaluate(() => window.__cls) < 0.02 && await p.evaluate(() => document.documentElement.scrollWidth) <= 390,
    '/fragen-pdf: no layout shift when the app runs, nothing wider than the phone')
  check(/\d+\u00a0Seiten · \d+,\d\u00a0MB/.test(await p.locator('.pdf-list li').first().innerText()), '/fragen-pdf names each PDF\'s pages and size')

  await ctx.setOffline(true)
  const off = await ctx.newPage()
  await off.goto(`${URL}pdf/einbuergerungstest-bayern.pdf`).catch(() => {})
  await off.waitForTimeout(300)
  check(await off.locator('[data-action=startLearn]').count() === 0, 'offline, a PDF link is not answered with the app shell')
  await ctx.close()
}

// Prüfungstermin and Tagesziel on home, at iPhone width, in light and dark.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(String(e)))
  const stored = () => p.evaluate(() => new Promise(done => {
    const open = indexedDB.open('lid')
    open.onsuccess = () => { const get = open.result.transaction('kv').objectStore('kv').get('lid.v2'); get.onsuccess = () => done(JSON.parse(get.result ?? 'null')) }
  }))
  // A local calendar day in the browser, `offset` days from today.
  const localDay = offset => p.evaluate(o => {
    const d = new Date(); d.setDate(d.getDate() + o)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }, offset)
  const overflow = () => p.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  await p.goto(URL)
  await p.waitForSelector('.readiness')
  check((await p.locator('.readiness .plan-set').innerText()).includes('Prüfungstermin eintragen'), 'home offers „Prüfungstermin eintragen“ while no date is set')
  await p.click('[data-action=editExamDate]')
  await p.waitForSelector('#exam-date')
  check(await p.getAttribute('#exam-date', 'min') === await localDay(0) && await p.locator('label:has(#exam-date)').innerText() !== '',
    'the native date field has a label and starts at today')
  check(!(await overflow()), 'the open date form fits a 390px phone')
  // A day in the past is refused by the field and nothing is saved.
  await p.fill('#exam-date', await localDay(-1))
  await p.click('.plan-edit button[type=submit]')
  check(await p.locator('#exam-date').count() === 1 && (await stored())?.examDate == null, 'a past exam date is not accepted')
  const exam = await localDay(44)
  await p.fill('#exam-date', exam)
  await p.click('.plan-edit button[type=submit]')
  await p.waitForSelector('.plan-date')
  const plan = await p.locator('.readiness .plan').innerText()
  check(/Prüfung am \w\w, \d+\. \S+/.test(plan) && plan.includes('noch 44 Tage') && (await stored()).examDate === exam,
    `the exam date is saved and counted down (${plan.split('\n')[0]})`)
  const goal = Number(await p.getAttribute('.goalbar', 'aria-valuemax'))
  check(/Tagesziel: \d+ Fragen/.test(plan) && plan.includes('heute 0 geschafft') && goal >= 10 && goal <= 60,
    `a daily goal between 10 and 60 with a progress bar (${goal})`)
  check(!(await overflow()), 'countdown and goal fit a 390px phone')
  await p.click('[data-action=startGoal]')
  await p.waitForSelector('.question')
  check((await stored()).session.ids.length === goal && (await stored()).session.mode === 'practice', 'the goal button starts practice with today\'s remaining goal')
  await p.waitForTimeout(450) // a new card ignores answer taps for 400 ms (double-tap guard)
  await p.click('.answer >> nth=0')
  await p.waitForSelector('.answer.right')
  await p.click('[data-action=leave]')
  await p.waitForSelector('.goalbar')
  check((await p.locator('.goal').innerText()).includes('heute 1 geschafft') && await p.getAttribute('.goalbar', 'aria-valuenow') === '1',
    'an answer counts towards today\'s goal')
  await p.reload()
  await p.waitForSelector('.plan-date')
  check((await p.locator('.plan-date').innerText()).includes('noch 44 Tage'), 'the exam date survives a reload')
  await p.emulateMedia({ colorScheme: 'dark' })
  await p.click('[data-action=editExamDate]')
  const scheme = await p.evaluate(() => getComputedStyle(document.querySelector('#exam-date')).colorScheme)
  check(scheme.includes('dark') && !(await overflow()), `dark mode: the date field follows the dark scheme (${scheme})`)
  await p.fill('#exam-date', await localDay(0))
  await p.click('.plan-edit button[type=submit]')
  await p.waitForSelector('.plan-date')
  check((await p.locator('.plan-date').innerText()).includes('Heute ist die Prüfung – viel Erfolg!'), 'on exam day home wishes luck')
  await p.click('[data-action=editExamDate]')
  await p.click('[data-action=clearExamDate]')
  await p.waitForSelector('.plan-set')
  check((await stored()).examDate === null, '„Termin entfernen“ clears the date')
  await ctx.close()
}

// Vorlesen: the speaker button on Lernen, Üben and question cards. Headless Chrome has no dependable voices, so a
// stand-in speechSynthesis records what the app reads (each piece "lasts" __pieceMs) and how it is cut off.
// Switched off for now (AUDIO in src/ui/view.ts): then no page may show the button.
const AUDIO = (await (await fetch(`${URL}frage/21`)).text()).includes('speak-toggle')
if (!AUDIO) {
  const p = await context.newPage()
  await p.goto(`${URL}frage/21`)
  check(await p.locator('.speak-toggle').count() === 0, 'Vorlesen is switched off: no speaker button')
  await p.close()
} else {
  const fakeSpeech = ({ voices }) => {
    const queue = []
    window.__spoken = []
    window.__cancels = 0
    window.__pieceMs = 250
    const play = () => {
      const u = queue[0]
      setTimeout(() => {
        if (queue[0] !== u) return
        queue.shift()
        u.onend?.({ type: 'end' })
        if (queue.length) play()
      }, window.__pieceMs)
    }
    const synth = {
      get speaking() { return queue.length > 0 },
      get pending() { return queue.length > 1 },
      paused: false,
      getVoices: () => voices,
      speak(u) {
        queue.push(u)
        window.__spoken.push(u.text)
        window.__utterance = { lang: u.lang, rate: u.rate, voice: u.voice?.name }
        if (queue.length === 1) play()
      },
      cancel() {
        window.__cancels++
        for (const u of queue.splice(0)) u.onerror?.({ type: 'error', error: 'interrupted' })
      },
      resume() {}, pause() {},
      addEventListener() {},
    }
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
  }
  const GERMAN = [
    { name: 'Samantha', lang: 'en-US', localService: true, default: true },
    { name: 'Google Deutsch', lang: 'de-DE', localService: false, default: false },
    { name: 'Anna', lang: 'de-DE', localService: true, default: false },
  ]
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await ctx.addInitScript(fakeSpeech, { voices: GERMAN })
  await ctx.addInitScript(() => {
    window.__cls = 0
    new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value }).observe({ type: 'layout-shift', buffered: true })
  })
  const p = await ctx.newPage()
  p.on('pageerror', e => errors.push(String(e)))
  p.on('console', m => m.type() === 'error' && !/status of 404/.test(m.text()) && errors.push(m.text()))
  const spoken = () => p.evaluate(() => window.__spoken)
  const btn = '#app .question .speak-toggle'
  const pressed = () => p.getAttribute(btn, 'aria-pressed')
  const quiet = () => p.waitForFunction(s => document.querySelector(s)?.getAttribute('aria-pressed') === 'false', btn)
  const overflow = () => p.evaluate(() => document.documentElement.scrollWidth > innerWidth)

  await p.goto(URL)
  await p.waitForSelector('[data-action=startLearn]')
  await p.click('[data-action=startLearn]')
  await p.waitForSelector(btn)
  check(await p.locator(btn).isVisible() && await p.evaluate(() => document.documentElement.classList.contains('can-speak')),
    'Lernen: the speaker button shows where there is a German voice')
  check(await p.getAttribute(btn, 'aria-label') === 'Vorlesen' && await pressed() === 'false' && !(await overflow()),
    'the button says „Vorlesen“, is not pressed, and the card fits a 390px phone')
  await p.waitForTimeout(500) // the explanation loads with the first card
  await p.click(btn)
  check(await pressed() === 'true' && await p.getAttribute(btn, 'aria-label') === 'Vorlesen' && await p.getAttribute(btn, 'title') === 'Stopp'
    && await p.locator(`${btn}.on`).count() === 1,
    'while it reads, the button is pressed (its name stays „Vorlesen“, the tooltip says „Stopp“)')
  {
    const read = await spoken()
    const u = await p.evaluate(() => window.__utterance)
    check(read[0]?.startsWith('In Deutschland dürfen Menschen offen etwas gegen die Regierung sagen') && read[1] === 'A: hier Religionsfreiheit gilt.'
      && read[4] === 'D: hier Meinungsfreiheit gilt.' && read[5] === 'Richtig ist D: hier Meinungsfreiheit gilt.' && read.length > 6,
      `Lernen reads the question, A–D, the right answer and the explanation, piece by piece (${read.length} pieces)`)
    check(u.lang === 'de-DE' && u.rate === 0.9 && u.voice === 'Anna', `German, rate 0.9, the local de-DE voice (${JSON.stringify(u)})`)
  }
  await p.click(btn)
  check(await pressed() === 'false' && await p.getAttribute(btn, 'aria-label') === 'Vorlesen' && await p.evaluate(() => window.__cancels) > 0,
    'a tap while it reads stops it')
  await p.click(btn)
  check(await pressed() === 'true', 'a further tap reads again')
  await p.click('.dock .primary')
  await p.waitForFunction(() => document.querySelector('#app .question .muted')?.textContent.includes('Nr. 2'))
  check(await pressed() === 'false' && !(await p.evaluate(() => speechSynthesis.speaking)), 'the next card stops the reading')
  // V reads aloud (and stops) from the keyboard.
  await p.evaluate(() => { window.__spoken = [] })
  await p.keyboard.press('v')
  check(await pressed() === 'true' && (await spoken())[0]?.includes('Lebensjahr'), 'V reads the card aloud')
  await p.keyboard.press('v')
  check(await pressed() === 'false', 'V again stops it')
  // Going to the background stops it too.
  await p.click(btn)
  await p.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.visibilityState
  })
  check(await pressed() === 'false' && !(await p.evaluate(() => speechSynthesis.speaking)), 'the app going to the background stops the reading')
  await p.click(btn)
  await p.click('.topbar [data-action=leave]')
  await p.waitForSelector('[data-action=startPractice]')
  check(!(await p.evaluate(() => speechSynthesis.speaking)), 'leaving the session stops the reading')

  // Üben: before answering only question and answers; after it, the next tap adds the solution and the explanation.
  await p.evaluate(() => { window.__spoken = []; window.__pieceMs = 20 })
  await p.click('[data-action=startPractice]')
  await p.waitForSelector(btn)
  await p.waitForTimeout(450)
  await p.click(btn)
  await quiet()
  {
    const read = await spoken()
    check(read.length >= 5 && read.at(-1).startsWith('D: ') && !read.some(t => t.startsWith('Richtig')),
      `Üben before answering: question and A–D, no solution (${read.length} pieces)`)
  }
  await p.click('.answer >> nth=1')
  await p.waitForSelector('.answer.right')
  await p.evaluate(() => { window.__spoken = [] })
  await p.click(btn)
  await quiet()
  {
    const read = await spoken()
    check(read[0]?.startsWith('Richtig ist ') && read.length > 1, `after answering, the second tap reads the solution and the explanation (${read[0]})`)
  }
  await p.evaluate(() => { window.__spoken = [] })
  await p.click(btn)
  await quiet()
  {
    const read = await spoken()
    check(read.length > 6 && read[1]?.startsWith('A: ') && read.some(t => t.startsWith('Richtig ist ')),
      `a later tap on the answered card reads the whole card again (${read.length} pieces)`)
  }
  check(await p.locator('.dock .primary').isVisible() && !(await overflow()), 'Üben after the answer still fits a 390px phone')
  await p.click('.topbar [data-action=leave]')

  // The exam has no audio, like the real test.
  await p.waitForSelector('[data-action=startExam]')
  await p.click('[data-action=startExam]')
  await p.waitForSelector('.grid')
  check(await p.locator('.speak-toggle').count() === 0, 'no speaker button in the exam')
  await p.evaluate(() => { window.__spoken = [] })
  await p.keyboard.press('v')
  check((await spoken()).length === 0, 'V does nothing in the exam')

  // A prerendered question page: the button's room is in the served HTML, so showing it moves nothing.
  const q21 = await ctx.newPage()
  q21.on('pageerror', e => errors.push(String(e)))
  await q21.goto(`${URL}frage/21`)
  await q21.waitForFunction(() => !document.querySelector('#app[data-prerendered]') && document.querySelector('#app')?.dataset.screen === 'question')
  await q21.waitForTimeout(400)
  const cls = await q21.evaluate(() => window.__cls)
  check(cls < 0.02 && await q21.locator('.question .speak-toggle').isVisible(), `/frage/21: the speaker button shows without layout shift (CLS ${cls.toFixed(4)})`)
  await q21.click('.question .speak-toggle')
  {
    const read = await q21.evaluate(() => window.__spoken)
    check(read[0] === 'Welches ist das Wappen der Bundesrepublik Deutschland?' && read[1] === 'A: Bild 1' && read[5] === 'Richtig ist A: Bild 1'
      && read[6]?.startsWith('Bild 1 zeigt das Bundeswappen'), 'a question page reads picture answers as „Bild 1“ and then the explanation')
  }
  await q21.click('a[rel=next]')
  await q21.waitForURL(/frage\/22$/)
  check(!(await q21.evaluate(() => speechSynthesis.speaking)), 'leaving the page ends the reading')
  await ctx.close()

  // No speech at all, or no German voice: the button keeps its room but never shows.
  const boxOf = async (voices, removed) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    if (removed) await c.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true }))
    else await c.addInitScript(fakeSpeech, { voices })
    const pg = await c.newPage()
    pg.on('pageerror', e => errors.push(String(e)))
    await pg.goto(`${URL}frage/21`)
    await pg.waitForFunction(() => document.querySelector('#app')?.dataset.screen === 'question')
    await pg.waitForTimeout(300)
    const result = {
      visible: await pg.locator('.question .speak-toggle').isVisible(),
      box: await pg.locator('.question .speak-toggle').boundingBox(),
      h1: (await pg.locator('h1').boundingBox()).y,
    }
    await pg.keyboard.press('v')
    result.spoke = await pg.evaluate(() => (window.__spoken ?? []).length)
    await c.close()
    return result
  }
  const withVoice = await boxOf(GERMAN, false)
  const englishOnly = await boxOf([GERMAN[0]], false)
  const none = await boxOf(null, true)
  check(!englishOnly.visible && englishOnly.spoke === 0 && !none.visible && none.box?.width === 32,
    'without a German voice, or without speech at all, the speaker button stays invisible')
  check(withVoice.box && englishOnly.box && withVoice.box.x === englishOnly.box.x && withVoice.box.y === none.box.y && withVoice.h1 === none.h1,
    'its room is kept either way: the card looks the same with and without a voice')
}

check(errors.length === 0, `no console errors ${errors.length ? JSON.stringify(errors) : ''}`)
await browser.close()
server?.close()
