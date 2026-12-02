// What the build and the checks need to know about a written PDF (scripts/pdf.mjs writes them; prerender.mjs names
// their size on /fragen-pdf; seo-check.mjs checks every linked one): is it a whole PDF, how long, how large.
import { readFileSync } from 'node:fs'

/** { valid, bytes, pages } of a PDF file (or a Buffer). `valid`: a PDF header, an end-of-file mark and at least one page. */
export const pdfInfo = fileOrBuffer => {
  const data = Buffer.isBuffer(fileOrBuffer) ? fileOrBuffer : readFileSync(fileOrBuffer)
  const text = data.toString('latin1')
  // Chrome writes plain (uncompressed) page objects: count them, not the /Pages tree nodes.
  const pages = text.match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length ?? 0
  const valid = text.startsWith('%PDF-') && text.slice(-1024).includes('%%EOF') && pages > 0
  return { valid, bytes: data.length, pages }
}
