// Fonts embedded in a PowerPoint file (ppt/fonts/*.fntdata). PowerPoint stores them as Embedded OpenType:
// a header followed by the TrueType data, sometimes XOR-obfuscated, rarely MTX-compressed (not supported).
import type { Deck, EmbeddedFont } from './model'

const b64ToBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

/** The plain TrueType/OpenType bytes inside an .fntdata (EOT) file, or null if Folio can't read it. */
export function eotToSfnt(eot: Uint8Array): Uint8Array | null {
  if (eot.length < 82) return null
  const v = new DataView(eot.buffer, eot.byteOffset, eot.byteLength)
  const sig = v.getUint32(0)
  if (sig === 0x00010000 || sig === 0x4f54544f || sig === 0x74727565) return eot // already a plain font
  const total = v.getUint32(0, true), size = v.getUint32(4, true), flags = v.getUint32(12, true)
  if (v.getUint16(34, true) !== 0x504c || total > eot.length || size > total) return null // 'LP' magic
  if (flags & 0x4) return null // MTX compressed
  const data = eot.slice(total - size, total)
  if (flags & 0x10000000) for (let i = 0; i < data.length; i++) data[i] ^= 0x50
  const s = new DataView(data.buffer).getUint32(0)
  return s === 0x00010000 || s === 0x4f54544f || s === 0x74727565 ? data : null
}

const loaded = new Set<string>()

/** Makes the deck's embedded fonts available to the page. Safe to call on every render. */
export function registerDeckFonts(deck: Pick<Deck, 'fonts'> | null | undefined) {
  if (!deck?.fonts?.length || typeof FontFace === 'undefined') return
  for (const f of deck.fonts) {
    const key = `${f.family}|${f.kind}|${f.data.length}`
    if (loaded.has(key)) continue
    loaded.add(key)
    const sfnt = eotToSfnt(b64ToBytes(f.data))
    if (!sfnt) continue
    const face = new FontFace(f.family, sfnt.slice().buffer, { weight: f.kind.startsWith('bold') ? '700' : '400', style: /italic/i.test(f.kind) ? 'italic' : 'normal' })
    face.load().then((ff) => document.fonts.add(ff)).catch(() => {})
  }
}

export type { EmbeddedFont }
