// Editor HTML → EPUB 3 e-book (with an EPUB 2 table of contents for older readers).
// Each top-level heading 1 starts a new chapter; footnotes are kept per chapter.
import JSZip from 'jszip'
import { expandForExport } from './formats'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const CSS = `body { font-family: serif; line-height: 1.5; margin: 0 4%; }
h1 { font-size: 1.6em; margin: 1.2em 0 .6em; } h2 { font-size: 1.3em; } h3 { font-size: 1.1em; } h4 { font-size: 1em; font-style: italic; }
p { margin: 0 0 .7em; }
blockquote { border-left: 3px solid #bbb; margin-left: 0; padding-left: 1em; font-style: italic; }
table { border-collapse: collapse; width: 100%; margin: 1em 0; }
td, th { border: 1px solid #ccc; padding: 4px 8px; vertical-align: top; }
th { background: #f2f2f2; text-align: left; }
td p, th p { margin: 0; }
img { max-width: 100%; height: auto; }
pre { white-space: pre-wrap; background: #f5f5f5; padding: .5em; font-size: .9em; }
ul[data-type="taskList"] { list-style: none; padding-left: 0; }
.footnotes { font-size: .85em; }
.page-break { page-break-after: always; break-after: page; height: 0; }
.math-block { text-align: center; margin: 1em 0; }
`

function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

const xhtml = (title: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${body}
</body>
</html>`

export async function exportEpub(bodyHtml: string, title: string, author: string, extraCss = ''): Promise<string> {
  const doc = new DOMParser().parseFromString(`<body>${bodyHtml}</body>`, 'text/html')
  // The e-book reader builds its own contents list.
  doc.body.querySelectorAll('div[data-toc]').forEach((n) => n.remove())
  doc.body.querySelectorAll('[data-comment-id]').forEach((n) => n.replaceWith(...Array.from(n.childNodes)))

  // Split at each heading 1.
  const chapters: { title: string; nodes: Node[] }[] = []
  for (const node of Array.from(doc.body.childNodes)) {
    if (node.nodeName === 'H1' || !chapters.length) {
      chapters.push({ title: node.nodeName === 'H1' ? (node.textContent || '').trim() || 'Untitled' : title, nodes: [] })
    }
    chapters[chapters.length - 1].nodes.push(node)
  }
  if (!chapters.length) chapters.push({ title, nodes: [] })

  const zip = new JSZip()
  // No directory entries: some e-book checkers complain about them.
  const add = (path: string, data: string, opts: JSZip.JSZipFileOptions = {}) => zip.file(path, data, { createFolders: false, ...opts })
  add('mimetype', 'application/epub+zip', { compression: 'STORE' })
  add('META-INF/container.xml', `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`)
  add('OEBPS/style.css', CSS + '\n' + extraCss)

  const images: { href: string; mime: string }[] = []
  const imageByData = new Map<string, string>()
  const serializer = new XMLSerializer()
  const navItems: { file: string; title: string; subs: { id: string; text: string }[]; math: boolean }[] = []

  chapters.forEach((ch, i) => {
    const holder = doc.createElement('div')
    ch.nodes.forEach((n) => holder.appendChild(n))
    const expanded = new DOMParser().parseFromString(`<body>${expandForExport(holder.innerHTML)}</body>`, 'text/html').body
    // Images: move data URLs into files.
    expanded.querySelectorAll('img').forEach((img) => {
      const src = img.getAttribute('src') || ''
      const m = /^data:(image\/(png|jpe?g|gif|svg\+xml|webp));base64,(.*)$/i.exec(src)
      if (!m) { if (!/^https?:/.test(src)) img.remove(); return }
      let href = imageByData.get(src)
      if (!href) {
        const ext = m[2].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg')
        href = `images/image${images.length + 1}.${ext}`
        images.push({ href, mime: m[1].toLowerCase().replace('jpg', 'jpeg') })
        add(`OEBPS/${href}`, m[3], { base64: true })
        imageByData.set(src, href)
      }
      img.setAttribute('src', href)
      if (!img.hasAttribute('alt')) img.setAttribute('alt', '')
      img.removeAttribute('data-align')
    })
    // Headings get ids for the contents list.
    const subs: { id: string; text: string }[] = []
    expanded.querySelectorAll('h1, h2').forEach((h, k) => {
      if (!h.id) h.id = `c${i + 1}-h${k + 1}`
      if (h.tagName === 'H2') subs.push({ id: h.id, text: (h.textContent || '').trim() })
    })
    expanded.querySelectorAll('[contenteditable], [draggable]').forEach((e) => { e.removeAttribute('contenteditable'); e.removeAttribute('draggable') })
    const body = Array.from(expanded.childNodes).map((n) => serializer.serializeToString(n)).join('\n')
      .replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '')
    const file = `chapter${i + 1}.xhtml`
    add(`OEBPS/${file}`, xhtml(ch.title, body))
    navItems.push({ file, title: ch.title, subs, math: body.includes('<math') })
  })

  const nav = `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${navItems.map((c) =>
    `<li><a href="${c.file}">${esc(c.title)}</a>${c.subs.length ? `<ol>${c.subs.map((s) => `<li><a href="${c.file}#${s.id}">${esc(s.text)}</a></li>`).join('')}</ol>` : ''}</li>`).join('')}</ol></nav>`
  add('OEBPS/nav.xhtml', xhtml('Contents', nav))

  const id = `urn:uuid:${uuid()}`
  let order = 0
  const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${id}"/></head>
<docTitle><text>${esc(title)}</text></docTitle><navMap>${navItems.map((c) =>
    `<navPoint id="n${++order}" playOrder="${order}"><navLabel><text>${esc(c.title)}</text></navLabel><content src="${c.file}"/>${c.subs.map((s) =>
      `<navPoint id="n${++order}" playOrder="${order}"><navLabel><text>${esc(s.text)}</text></navLabel><content src="${c.file}#${s.id}"/></navPoint>`).join('')}</navPoint>`).join('')}</navMap></ncx>`
  add('OEBPS/toc.ncx', ncx)

  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${id}</dc:identifier>
<dc:title>${esc(title)}</dc:title>
<dc:language>en</dc:language>
${author ? `<dc:creator>${esc(author)}</dc:creator>` : ''}
<meta property="dcterms:modified">${modified}</meta>
<meta name="generator" content="Folio"/>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
${navItems.map((c, i) => `<item id="ch${i + 1}" href="${c.file}" media-type="application/xhtml+xml"${c.math ? ' properties="mathml"' : ''}/>`).join('\n')}
${images.map((im, i) => `<item id="img${i + 1}" href="${im.href}" media-type="${im.mime}"/>`).join('\n')}
</manifest>
<spine toc="ncx">
${navItems.map((_, i) => `<itemref idref="ch${i + 1}"/>`).join('\n')}
</spine>
</package>`
  add('OEBPS/content.opf', opf)
  return zip.generateAsync({ type: 'base64', mimeType: 'application/epub+zip', compression: 'DEFLATE' })
}
