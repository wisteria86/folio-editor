// Plain formats: native .folio, HTML, Markdown and plain text — both directions.
import TurndownService from 'turndown'
import type { JSONContent } from '@tiptap/react'
import { DEFAULT_PAGE, pageDims, type PageSetup } from './page'

export interface FolioFile {
  format: 'folio'
  version: 1
  page: PageSetup
  content: JSONContent
  savedAt: string
}

export function toFolio(content: JSONContent, page: PageSetup): string {
  const file: FolioFile = { format: 'folio', version: 1, page, content, savedAt: new Date().toISOString() }
  return JSON.stringify(file)
}

export function fromFolio(text: string): { content: JSONContent; page: PageSetup } {
  const f = JSON.parse(text) as FolioFile
  if (f.format !== 'folio' || !f.content) throw new Error('This is not a Folio document.')
  return { content: f.content, page: { ...DEFAULT_PAGE, ...f.page } }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** A standalone web page that looks like the printed document. */
export function toHtmlPage(bodyHtml: string, title: string, page: PageSetup): string {
  const d = pageDims(page)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  @page { size: ${d.w}mm ${d.h}mm; margin: ${page.marginCm}cm; }
  body { font-family: Calibri, Carlito, "Segoe UI", system-ui, sans-serif; font-size: 11pt; line-height: 1.5; color: #1d1d1f; max-width: ${d.w - page.marginCm * 20}mm; margin: 2rem auto; padding: 0 1rem; }
  h1 { font-size: 20pt; } h2 { font-size: 16pt; } h3 { font-size: 13pt; } h4 { font-size: 11pt; font-style: italic; }
  blockquote { border-left: 3px solid #bbb; margin-left: 0; padding-left: 1em; color: #555; font-style: italic; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; }
  td, th { border: 1px solid #ccc; padding: 4px 8px; vertical-align: top; }
  th { background: #f2f2f2; text-align: left; }
  td p, th p { margin: 0; }
  img { max-width: 100%; height: auto; }
  pre { background: #f5f5f5; padding: .75em 1em; border-radius: 4px; overflow-x: auto; }
  .page-break { page-break-after: always; break-after: page; height: 0; }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>
`
}

function turndown() {
  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' })
  td.addRule('strike', { filter: ['s', 'del'], replacement: (c) => `~~${c}~~` })
  td.addRule('mark', { filter: ['mark'], replacement: (c) => `==${c}==` })
  // GitHub-style tables
  td.addRule('tableCell', {
    filter: ['th', 'td'],
    replacement: (content) => ` ${content.replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim()} |`,
  })
  td.addRule('tableRow', {
    filter: 'tr',
    replacement: (content, node) => {
      const tr = node as HTMLTableRowElement
      let out = `\n|${content}`
      const isFirst = tr.closest('table')?.querySelector('tr') === tr
      if (isFirst) out += `\n|${Array.from(tr.cells).map(() => ' --- |').join('')}`
      return out
    },
  })
  td.addRule('table', { filter: 'table', replacement: (content) => `\n\n${content.trim()}\n\n` })
  td.addRule('tableSection', { filter: ['thead', 'tbody', 'tfoot', 'colgroup', 'col'], replacement: (c) => c })
  return td
}

export function toMarkdown(bodyHtml: string): string {
  const html = bodyHtml
    .replace(/<div[^>]*data-page-break[^>]*><\/div>/g, '<hr>') // page breaks become rules
    .replace(/<li><p>/g, '<li>').replace(/<\/p><\/li>/g, '</li>') // tight lists
  return turndown().turndown(html).replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

export function toPlainText(text: string): string {
  return text.replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

// ---- Incoming plain formats ----

/** Minimal Markdown → HTML for opening .md files (headings, lists, emphasis, links, code, quotes, tables, rules). */
export function markdownToHtml(md: string): string {
  const inline = (s: string) => esc(s)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img alt="$1" src="$2">')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_m, a, b) => `<strong>${a || b}</strong>`)
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/==([^=]+)==/g, '<mark>$1</mark>')
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  let html = ''
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (/^```/.test(line)) {
      const code: string[] = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++])
      i++
      html += `<pre><code>${esc(code.join('\n'))}</code></pre>`
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) { const l = Math.min(4, h[1].length); html += `<h${l}>${inline(h[2])}</h${l}>`; i++; continue }
    if (/^(\s*[-*_]){3,}\s*$/.test(line)) { html += '<hr>'; i++; continue }
    if (/^>\s?/.test(line)) {
      const q: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ''))
      html += `<blockquote><p>${inline(q.join(' '))}</p></blockquote>`
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()))
      html += '<table><tbody><tr>' + cells(line).map((c) => `<th><p>${c}</p></th>`).join('') + '</tr>'
      i += 2
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        html += '<tr>' + cells(lines[i++]).map((c) => `<td><p>${c}</p></td>`).join('') + '</tr>'
      }
      html += '</tbody></table>'
      continue
    }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (li) {
      const ordered = /\d/.test(li[2])
      const tag = ordered ? 'ol' : 'ul'
      html += `<${tag}>`
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i])
        if (!m || /\d/.test(m[2]) !== ordered) break
        const task = /^\[( |x)\]\s+(.*)$/i.exec(m[3])
        html += `<li><p>${inline(task ? (task[1] === ' ' ? '☐ ' : '☑ ') + task[2] : m[3])}</p></li>`
        i++
      }
      html += `</${tag}>`
      continue
    }
    if (!line.trim()) { i++; continue }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|>|```|\s*([-*+]|\d+[.)])\s)/.test(lines[i])) para.push(lines[i++])
    html += `<p>${inline(para.join(' '))}</p>`
  }
  return html
}

export function textToHtml(text: string): string {
  return text.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')
}

/** Pull the <body> out of an HTML file and drop scripts. */
export function cleanHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, style, link, meta, iframe, object, embed').forEach((n) => n.remove())
  doc.querySelectorAll('*').forEach((el) => {
    for (const a of Array.from(el.attributes)) if (/^on/i.test(a.name)) el.removeAttribute(a.name)
  })
  return doc.body.innerHTML
}
