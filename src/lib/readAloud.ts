// Read aloud: speaks the document with the computer's own voices (works offline) and
// highlights the sentence being read.
import { Extension } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'

export const readAloudKey = new PluginKey<{ from: number; to: number } | null>('readAloud')

export const ReadAloudHighlight = Extension.create({
  name: 'readAloudHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: readAloudKey,
        state: {
          init: (): { from: number; to: number } | null => null,
          apply: (tr, value) => {
            const meta = tr.getMeta(readAloudKey)
            if (meta !== undefined) return meta
            if (!value || !tr.docChanged) return value
            return { from: tr.mapping.map(value.from), to: tr.mapping.map(value.to) }
          },
        },
        props: {
          decorations(state) {
            const r = readAloudKey.getState(state)
            if (!r || r.to <= r.from) return null
            return DecorationSet.create(state.doc, [Decoration.inline(r.from, r.to, { class: 'reading-now' })])
          },
        },
      }),
    ]
  },
})

export interface Sentence { text: string; from: number; to: number }

/** Splits the document, from `start` on, into sentences with their positions. */
export function sentencesFrom(doc: PMNode, start: number, end = doc.content.size): Sentence[] {
  const out: Sentence[] = []
  doc.nodesBetween(start, end, (node, pos) => {
    if (!node.isTextblock) return true
    // Map each character of the block's text to a document position.
    let text = ''
    const map: number[] = []
    node.forEach((child, offset) => {
      if (child.isText) {
        for (let i = 0; i < child.text!.length; i++) { text += child.text![i]; map.push(pos + 1 + offset + i) }
      } else if (child.type.name === 'hardBreak') { text += ' '; map.push(pos + 1 + offset) }
    })
    const re = /[^.!?…]+(?:[.!?…]+["”’)\]]*|$)\s*/g
    for (const m of text.matchAll(re)) {
      const s = m[0].trim()
      if (!s) continue
      const a = m.index! + (m[0].length - m[0].trimStart().length)
      const b = a + s.length - 1
      const from = map[a]
      const to = map[b] + 1
      if (to <= start) continue
      out.push({ text: s, from, to })
    }
    return false
  })
  return out
}

export function voices(): SpeechSynthesisVoice[] {
  return typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices()
}
