// Smart paste: text copied from PDFs, e-mails and web pages often arrives with a line break
// at the end of every line, words split by hyphens, doubled spaces and odd characters.
// This turns it back into clean paragraphs and lists.

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const BULLET = /^\s*([•●◦▪▫■□‣⁃∙·*–—-])\s+(.*)$/
const NUMBER = /^\s*((?:\d{1,3}|[a-zA-Z]|[ivxIVX]{1,4})[.)])\s+(.*)$/

export interface CleanResult { html: string; fixes: number; text: string }

/** Small fixes that apply to any pasted text. Returns the fixed text and how many fixes were made. */
export function tidyText(s: string, inHtml = false): { text: string; fixes: number } {
  let fixes = 0
  const rep = (re: RegExp, to: string) => { s = s.replace(re, (...m) => { fixes++; return to.replace(/\$(\d)/g, (_, i) => m[+i] ?? '') }) }
  rep(/­/g, '')                        // soft hyphens
  rep(/ﬁ/g, 'fi'); rep(/ﬂ/g, 'fl'); rep(/ﬀ/g, 'ff'); rep(/ﬃ/g, 'ffi'); rep(/ﬄ/g, 'ffl')
  rep(/[​﻿]/g, '')                // zero-width characters
  rep(/(\S)[  ]{2,}(?=\S)/g, '$1 ')    // runs of spaces inside a line
  if (!inHtml) rep(/[ \t]+$/gm, '')         // trailing spaces
  rep(/ +([,.;:!?])(?=\s|$)/g, '$1')        // space before punctuation
  return { text: s, fixes }
}

/** Converts pasted plain text into HTML paragraphs and lists, joining lines that were wrapped by hand. */
export function cleanPlainText(raw: string): CleanResult {
  let fixes = 0
  let text = raw.replace(/\r\n?/g, '\n')
  const t = tidyText(text)
  text = t.text
  fixes += t.fixes

  const blocks = text.split(/\n[ \t]*\n+/)
  const out: string[] = []
  const plain: string[] = []
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    if (!lines.length) continue
    // Typical width of a full line in this block: wrapped lines are close to it.
    const width = Math.max(...lines.map((l) => l.length))
    const paras: { kind: 'p' | 'ul' | 'ol'; text: string }[] = []
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim()
      const b = BULLET.exec(line)
      const n = !b && NUMBER.exec(line)
      if (b) { paras.push({ kind: 'ul', text: b[2] }); continue }
      if (n && /^\d|^[a-z][.)]$/i.test(n[1]) && lines.length > 1) { paras.push({ kind: 'ol', text: n[2] }); continue }
      const prev = paras[paras.length - 1]
      const prevLine = i > 0 ? lines[i - 1].trim() : ''
      // Join this line to the previous one when the previous line was wrapped (long and not ending a heading or label).
      const wrapped = prev && prevLine.length >= Math.min(60, width * 0.6) && !/[:]$/.test(prevLine) && width >= 30
      const continuesWord = prev && /[a-z]-$/.test(prev.text) && /^[a-z]/.test(line)
      if (continuesWord) { prev.text = prev.text.slice(0, -1) + line; fixes++; continue }
      if (wrapped || (prev && prev.kind !== 'p' && !/[.!?]$/.test(prev.text) && /^[a-z]/.test(line))) { prev.text = `${prev.text} ${line}`; fixes++; continue }
      paras.push({ kind: 'p', text: line })
    }
    let list: 'ul' | 'ol' | null = null
    for (const p of paras) {
      if (p.kind !== 'p') {
        if (list !== p.kind) { if (list) out.push(`</${list}>`); out.push(`<${p.kind}>`); list = p.kind }
        out.push(`<li><p>${esc(p.text)}</p></li>`)
      } else {
        if (list) { out.push(`</${list}>`); list = null }
        out.push(`<p>${esc(p.text)}</p>`)
      }
      plain.push(p.text)
    }
    if (list) out.push(`</${list}>`)
  }
  return { html: out.join(''), fixes, text: plain.join('\n\n') }
}

/** Applies the small text fixes to the text inside pasted HTML, leaving the markup alone. */
export function tidyHtml(html: string): { html: string; fixes: number } {
  let fixes = 0
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest('pre, code')) continue
    const t = tidyText(n.nodeValue || '', true)
    if (t.fixes) { n.nodeValue = t.text; fixes += t.fixes }
  }
  return { html: fixes ? doc.body.innerHTML : html, fixes }
}
