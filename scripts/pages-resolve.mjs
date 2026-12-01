// How GitHub Pages maps a URL path below the site root to a file, shared by scripts/pages-server.mjs (serving)
// and scripts/seo-check.mjs (checking that links resolve):
//   x            → x if it is a file, else 301 to x/ if x is a directory, else x.html
//   x/           → x/index.html
//   anything else (or a missing file) → 404.html, status 404
import { existsSync, statSync } from 'node:fs'
import { join, normalize } from 'node:path'

/**
 * `rel` is the decoded path below the site root, without a leading slash ('' for the root).
 * Returns { status: 200, file } | { status: 301, location } (relative to the root) | { status: 404, file }.
 */
export const resolvePath = (dist, rel) => {
  const clean = normalize(`/${rel}`).slice(1)
  const notFound = { status: 404, file: join(dist, '404.html') }
  if (clean.startsWith('..')) return notFound
  const full = join(dist, clean)
  const isFile = p => existsSync(p) && statSync(p).isFile()
  if (clean === '' || clean.endsWith('/')) {
    const index = join(full, 'index.html')
    return isFile(index) ? { status: 200, file: index } : notFound
  }
  if (isFile(full)) return { status: 200, file: full }
  if (existsSync(full) && statSync(full).isDirectory()) return { status: 301, location: `${clean}/` }
  if (isFile(`${full}.html`)) return { status: 200, file: `${full}.html` }
  return notFound
}
