// Screenshots of the production build with a realistic study state, for the README and for design review.
// Usage: pnpm build && node scripts/screens.mjs <dir> [--readme]
//   <dir>      home, catalog, verlauf, a question page and a learn card at 430x932 (light, dark) and 1280x800 (light)
//   --readme   also writes docs/screenshots/{light,dark}-{home,question,catalog,learn,practice,exam}.png (430x932 at 2x)
// Serves dist/ itself like GitHub Pages (scripts/pages-server.mjs); URL=http://… uses a server of your own instead.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { startPagesServer } from './pages-server.mjs'

const server = process.env.URL ? null : await startPagesServer(0)
const URL = process.env.URL ?? `http://localhost:${server.address().port}/lid-trainer/`
const dir = process.argv[2]
const readme = process.argv.includes('--readme')
if (!dir) throw new Error('usage: node scripts/screens.mjs <dir> [--readme]')
mkdirSync(dir, { recursive: true })

const DAY = 86_400_000
const now = Date.now()
const id = n => `general-${String(n).padStart(3, '0')}`
/** A few weeks into studying: most general questions seen, some missed, a handful bookmarked, eight exams. */
const seed = () => {
  const progress = {}
  const read = {}
  for (let n = 1; n <= 300; n++) {
    if (n <= 240) read[id(n)] = now - 10 * DAY + n * 1000
    if (n <= 170) progress[id(n)] = { c: 3, w: n % 7 === 0 ? 1 : 0, st: 3, t: now - 2 * DAY }
    else if (n <= 215) progress[id(n)] = { c: 1, w: 0, st: 1, t: now - DAY }
    else if (n <= 228) progress[id(n)] = { c: 0, w: 1, st: 0, t: now - DAY }
  }
  for (let n = 1; n <= 10; n++) {
    read[`BY-${String(n).padStart(2, '0')}`] = now - 5 * DAY
    if (n <= 7) progress[`BY-${String(n).padStart(2, '0')}`] = { c: 3, w: 0, st: 3, t: now - 2 * DAY }
  }
  const scores = [29, 27, 28, 24, 25, 21, 18, 14]
  const exams = scores.map((score, i) => ({ date: now - (i * 3 + 1) * DAY, score, total: 33, state: 'BY' }))
  const marked = { [id(21)]: now, [id(87)]: now, [id(203)]: now, 'BY-08': now }
  return { state: 'BY', progress, exams, read, marked, session: null }
}

const browser = await chromium.launch({ channel: 'chrome' })

const open = async ({ width, height, scale, scheme, touch }) => {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: touch, hasTouch: touch, colorScheme: scheme })
  const p = await ctx.newPage()
  await p.goto(URL)
  await p.waitForSelector('text=Leben in Deutschland')
  await p.evaluate(state => new Promise(resolve => {
    const req = indexedDB.open('lid')
    req.onsuccess = () => {
      const tx = req.result.transaction('kv', 'readwrite')
      tx.objectStore('kv').put(JSON.stringify(state), 'lid.v2')
      tx.oncomplete = resolve
    }
  }), seed())
  await p.reload()
  await p.waitForSelector('.readiness')
  await p.evaluate(() => document.fonts.ready)
  return { ctx, p }
}
const go = async (p, path, sel) => {
  await p.goto(new globalThis.URL(path, URL).href)
  await p.waitForSelector(sel)
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(400)
}

for (const v of [
  { tag: 'phone-light', width: 430, height: 932, scale: 2, scheme: 'light', touch: true },
  { tag: 'phone-dark', width: 430, height: 932, scale: 2, scheme: 'dark', touch: true },
  { tag: 'desktop', width: 1280, height: 800, scale: 1, scheme: 'light', touch: false },
]) {
  const { ctx, p } = await open(v)
  const shot = name => p.screenshot({ path: `${dir}/${v.tag}-${name}.png` })
  await p.waitForTimeout(400)
  await shot('home')
  await p.screenshot({ path: `${dir}/${v.tag}-home-full.png`, fullPage: true })
  await go(p, 'katalog?filter=gemerkt', '#list .question')
  await shot('catalog')
  await go(p, 'verlauf', '.chart')
  await shot('verlauf')
  await go(p, 'frage/21', '#app[data-screen] .question')
  await shot('question')
  await go(p, 'lernen/21', '.question')
  await shot('learn')
  await ctx.close()
}

if (readme) {
  for (const scheme of ['light', 'dark']) {
    const { ctx, p } = await open({ width: 430, height: 932, scale: 2, scheme, touch: true })
    const shot = name => p.screenshot({ path: `docs/screenshots/${scheme}-${name}.png` })
    await p.waitForTimeout(400)
    await shot('home')
    // The question page as a visitor from a search meets it (prerendered, then taken over by the app).
    await go(p, 'frage/21', '#app[data-screen] .question')
    await shot('question')
    // The app's catalog, opened from the button on the served /katalog list.
    await go(p, 'katalog', '[data-action=browse]')
    await p.click('[data-action=browse]')
    await p.waitForSelector('#list .question')
    await p.waitForTimeout(400)
    await shot('catalog')
    await go(p, 'lernen/21', '.question')
    if (await p.locator('.en-toggle.on').count() === 0) await p.click('.en-toggle')
    await p.waitForTimeout(300)
    await shot('learn')
    await p.click('[data-action=leave]')
    await p.click('[data-action=startPractice]')
    await p.waitForTimeout(450)
    // Answer wrong on purpose, so the shot shows both marks.
    const right = await p.evaluate(async () => {
      const shown = document.querySelector('#app .question').dataset.id
      const { questions } = await (await fetch('data/questions.json')).json()
      return questions.find(q => q.id === shown).s
    })
    await p.locator('[data-action=choose]').nth((right + 1) % 4).click()
    await p.waitForTimeout(400)
    await shot('practice')
    await p.click('[data-action=leave]')
    await p.click('[data-action=startExam]')
    for (let i = 0; i < 4; i++) { await p.waitForTimeout(450); await p.locator('[data-action=choose]').nth(i % 4).click() }
    await p.waitForTimeout(300)
    await shot('exam')
    await ctx.close()
  }
}
await browser.close()
server?.close()
console.log(`screenshots in ${dir}${readme ? ' and docs/screenshots' : ''}`)
