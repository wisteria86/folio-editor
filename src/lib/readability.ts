// Readability: Flesch reading ease and grade level, sentence lengths, reading and speaking time.

const syllables = (word: string) => {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  if (!w) return 0
  if (w.length <= 3) return 1
  const groups = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g)
  return Math.max(1, groups ? groups.length : 1)
}

export interface Readability {
  words: number
  sentences: number
  avgSentence: number
  ease: number
  grade: number
  label: string
  readingMin: number
  speakingMin: number
  longSentences: string[]
}

export function readability(text: string): Readability {
  const sentences = text.split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter((s) => /\w/.test(s))
  const words = text.match(/[\p{L}\p{N}’'-]+/gu) || []
  const syl = words.reduce((a, w) => a + syllables(w), 0)
  const wc = words.length
  const sc = Math.max(1, sentences.length)
  const ease = wc ? 206.835 - 1.015 * (wc / sc) - 84.6 * (syl / wc) : 0
  const grade = wc ? 0.39 * (wc / sc) + 11.8 * (syl / wc) - 15.59 : 0
  const label = !wc ? '—' : ease >= 80 ? 'Very easy' : ease >= 65 ? 'Easy' : ease >= 50 ? 'Fairly difficult' : ease >= 30 ? 'Difficult' : 'Very difficult'
  const longSentences = sentences.filter((s) => (s.match(/\S+/g) || []).length > 30).slice(0, 5)
  return {
    words: wc, sentences: sentences.length, avgSentence: wc / sc,
    ease: Math.max(0, Math.min(100, ease)), grade: Math.max(0, grade), label,
    readingMin: wc / 230, speakingMin: wc / 140, longSentences,
  }
}

export const minutes = (m: number) => (m < 1 ? 'under a minute' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`)
