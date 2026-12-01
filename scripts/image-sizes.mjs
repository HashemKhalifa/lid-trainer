// Writes src/ui/image-sizes.json: the pixel size of every question image, so the app and the prerendered pages can
// give each <img> its width and height (no layout shift while it loads). Runs at the start of `pnpm build`.
// Reads PNG, JPEG and WebP headers directly; no image library needed.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const dir = join(root, 'public/data/images')
const out = join(root, 'src/ui/image-sizes.json')

/** [width, height] from the file header, or null for a format we do not read. */
export const sizeOf = buf => {
  // PNG: IHDR is the first chunk.
  if (buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)]
  // WebP: RIFF....WEBP then a VP8X, VP8 (lossy) or VP8L (lossless) chunk.
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16)
    if (chunk === 'VP8X') return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1]
    if (chunk === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff]
    if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21)
      return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]
    }
    return null
  }
  // JPEG: walk the segments to the first start-of-frame marker.
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let at = 2
    while (at + 9 < buf.length) {
      if (buf[at] !== 0xff) { at++; continue }
      const marker = buf[at + 1]
      const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
      if (isFrame) return [buf.readUInt16BE(at + 7), buf.readUInt16BE(at + 5)]
      at += 2 + buf.readUInt16BE(at + 2)
    }
  }
  return null
}

const sizes = {}
for (const name of readdirSync(dir).sort()) {
  const size = sizeOf(readFileSync(join(dir, name)))
  if (!size) throw new Error(`cannot read the size of ${name}`)
  sizes[`data/images/${name}`] = size
}
const json = `${JSON.stringify(sizes, null, 0).replace(/\],"/g, '],\n"').replace(/^\{/, '{\n').replace(/\}$/, '\n}')}\n`
let before = ''
try { before = readFileSync(out, 'utf8') } catch { /* first run */ }
if (json !== before) writeFileSync(out, json)
console.log(`image sizes: ${Object.keys(sizes).length} images${json === before ? '' : ' (updated)'}`)
