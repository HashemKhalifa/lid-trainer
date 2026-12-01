// End-to-end smoke test of the production build in real Chrome at iPhone Pro Max size.
// Usage: pnpm build && pnpm preview --port 4173 &  node scripts/smoke.mjs [screenshot-dir]
import { chromium } from 'playwright-core'

const URL = process.env.URL ?? 'http://localhost:4173/'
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
check((await text('.card')).includes('4/310'), 'a double tap on Weiter marks only the shown card as read')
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
  const sizes = await page.locator('.theme button').evaluateAll(bs => bs.map(b => b.getBoundingClientRect()).map(r => [r.width, r.height]))
  check(sizes.length === 3 && sizes.every(([w, h]) => w === h && w >= 36), 'appearance icons are round buttons (width equals height)')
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
await page.waitForSelector('text=Leben in Deutschland')
check((await text('header')).includes('310'), 'app works offline')

check(errors.length === 0, `no console errors ${errors.length ? JSON.stringify(errors) : ''}`)
await browser.close()
