// A small, safe calculator (no eval): numbers, + - * / ^ %, parentheses, functions
// (SUM, AVERAGE, COUNT, MIN, MAX, PRODUCT, ROUND, ABS, SQRT), and, inside tables,
// cell references like B2, ranges like B2:B5, and ABOVE, LEFT, BELOW and RIGHT.

export type Resolver = {
  cell?: (col: number, row: number) => number | null
  range?: (c1: number, r1: number, c2: number, r2: number) => number[]
  direction?: (dir: 'ABOVE' | 'LEFT' | 'BELOW' | 'RIGHT') => number[]
}

type Tok = { t: 'num'; v: number } | { t: 'op'; v: string } | { t: 'id'; v: string } | { t: '('; v: string } | { t: ')'; v: string } | { t: ','; v: string } | { t: ':'; v: string }

function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-')
  let i = 0
  while (i < s.length) {
    const ch = s[i]
    if (/\s/.test(ch)) { i++; continue }
    const num = /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?|^\.\d+/.exec(s.slice(i))
    if (num) { out.push({ t: 'num', v: parseFloat(num[0].replace(/,/g, '')) }); i += num[0].length; continue }
    const id = /^[A-Za-z_][A-Za-z_0-9]*/.exec(s.slice(i))
    if (id) { out.push({ t: 'id', v: id[0].toUpperCase() }); i += id[0].length; continue }
    if ('+-*/^%'.includes(ch)) { out.push({ t: 'op', v: ch }); i++; continue }
    if (ch === '(' || ch === ')' || ch === ',' || ch === ':' || ch === ';') { out.push({ t: (ch === ';' ? ',' : ch) as ',', v: ch }); i++; continue }
    throw new Error(`Unexpected “${ch}”`)
  }
  return out
}

const FUNCS: Record<string, (xs: number[]) => number> = {
  SUM: (xs) => xs.reduce((a, b) => a + b, 0),
  AVERAGE: (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0),
  AVG: (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0),
  COUNT: (xs) => xs.length,
  MIN: (xs) => (xs.length ? Math.min(...xs) : 0),
  MAX: (xs) => (xs.length ? Math.max(...xs) : 0),
  PRODUCT: (xs) => xs.reduce((a, b) => a * b, 1),
  ABS: (xs) => Math.abs(xs[0] ?? 0),
  SQRT: (xs) => Math.sqrt(xs[0] ?? 0),
  ROUND: (xs) => { const p = 10 ** (xs[1] ?? 0); return Math.round((xs[0] ?? 0) * p) / p },
}

const cellRef = (id: string) => { const m = /^([A-Z]{1,2})(\d{1,4})$/.exec(id); if (!m) return null; let c = 0; for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64); return { col: c - 1, row: +m[2] - 1 } }

export function evaluate(src: string, res: Resolver = {}): number {
  const toks = tokenize(src)
  let p = 0
  const peek = () => toks[p]
  const take = () => toks[p++]
  const expect = (t: string) => { const k = take(); if (!k || k.t !== t) throw new Error(`Expected ${t}`); return k }

  // Values inside a function call can be lists (ranges, ABOVE…).
  const listArg = (): number[] => {
    const k = peek()
    if (k?.t === 'id' && ['ABOVE', 'LEFT', 'BELOW', 'RIGHT'].includes(k.v)) { take(); return res.direction?.(k.v as 'ABOVE') ?? [] }
    if (k?.t === 'id' && toks[p + 1]?.t === ':') {
      const a = cellRef(k.v); take(); take()
      const bTok = take()
      const b = bTok?.t === 'id' ? cellRef(bTok.v) : null
      if (!a || !b) throw new Error('Bad range')
      return res.range?.(Math.min(a.col, b.col), Math.min(a.row, b.row), Math.max(a.col, b.col), Math.max(a.row, b.row)) ?? []
    }
    return [expr()]
  }
  const primary = (): number => {
    const k = take()
    if (!k) throw new Error('Incomplete formula')
    if (k.t === 'num') return k.v
    if (k.t === '(') { const v = expr(); expect(')'); return v }
    if (k.t === 'op' && k.v === '-') return -unary()
    if (k.t === 'op' && k.v === '+') return unary()
    if (k.t === 'id') {
      if (peek()?.t === '(') {
        take()
        const fn = FUNCS[k.v]
        if (!fn) throw new Error(`Unknown function ${k.v}`)
        const args: number[] = []
        if (peek()?.t !== ')') { args.push(...listArg()); while (peek()?.t === ',') { take(); args.push(...listArg()) } }
        expect(')')
        return fn(args)
      }
      if (k.v === 'PI') return Math.PI
      const ref = cellRef(k.v)
      if (ref && res.cell) return res.cell(ref.col, ref.row) ?? 0
      throw new Error(`Unknown name ${k.v}`)
    }
    throw new Error('Unexpected symbol')
  }
  const unary = (): number => {
    let v = primary()
    while (peek()?.t === 'op' && peek()!.v === '%') { take(); v /= 100 }
    return v
  }
  const power = (): number => { const b = unary(); if (peek()?.t === 'op' && peek()!.v === '^') { take(); return b ** power() } return b }
  const term = (): number => {
    let v = power()
    while (peek()?.t === 'op' && (peek()!.v === '*' || peek()!.v === '/')) { const op = take().v; const r = power(); v = op === '*' ? v * r : v / r }
    return v
  }
  function expr(): number {
    let v = term()
    while (peek()?.t === 'op' && (peek()!.v === '+' || peek()!.v === '-')) { const op = take().v; const r = term(); v = op === '+' ? v + r : v - r }
    return v
  }
  const v = expr()
  if (p < toks.length) throw new Error('Unexpected text at the end')
  if (!Number.isFinite(v)) throw new Error('Not a number')
  return v
}

/** Formats a result like the numbers it came from: thousands separators and decimals. */
export function formatNumber(v: number, opts: { grouping?: boolean; decimals?: number; prefix?: string; suffix?: string } = {}) {
  const decimals = opts.decimals ?? (Number.isInteger(v) ? 0 : Math.min(4, Math.max(2, (String(+v.toFixed(4)).split('.')[1] || '').length)))
  const s = v.toLocaleString('en-US', { useGrouping: opts.grouping ?? Math.abs(v) >= 10000, minimumFractionDigits: opts.decimals ?? 0, maximumFractionDigits: decimals })
  return `${opts.prefix || ''}${s}${opts.suffix || ''}`
}

/** Reads a number out of cell text such as "$1,200.50", "15%" or "(300)". */
export function parseNumber(text: string): number | null {
  const t = text.replace(/[\s ]/g, '')
  if (!t) return null
  const m = /^(\(?)[^\d.\-(]*(-?\d[\d,]*(\.\d+)?|-?\.\d+)\)?(%?)[^\d]*$/.exec(t)
  if (!m) return null
  let v = parseFloat(m[2].replace(/,/g, ''))
  if (m[1] === '(') v = -v
  if (m[4]) v /= 100
  return Number.isFinite(v) ? v : null
}

/** True when the text is a sum to work out, such as "450*3" or "(12+8)/4". */
export function looksLikeSum(s: string) {
  return /^[\d.,()\s+\-*/×÷^%]+$/.test(s) && /\d/.test(s) && /\d\s*[+\-*/×÷^]\s*[\d(.]/.test(s)
}
