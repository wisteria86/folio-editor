// Equations: LaTeX source in the document, typeset with KaTeX on screen and as MathML in
// exports. Word gets real equations (OMML) and LibreOffice gets formula objects.
import { Node, nodeInputRule, mergeAttributes } from '@tiptap/core'
import katex from 'katex'
import { TextSelection } from '@tiptap/pm/state'

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    math: {
      insertMath: (latex: string, display: boolean) => ReturnType
    }
  }
}

/** MathML string (<math>…</math>) for a LaTeX source. */
export function latexToMathml(latex: string, display = false): string {
  const html = katex.renderToString(latex || '\\square', { output: 'mathml', throwOnError: false, displayMode: display })
  const m = /<math[\s\S]*<\/math>/.exec(html)
  return m ? m[0] : `<math xmlns="http://www.w3.org/1998/Math/MathML"><mtext>${latex}</mtext></math>`
}

function renderInto(el: HTMLElement, latex: string, display: boolean) {
  try {
    katex.render(latex || '\\square', el, { throwOnError: true, displayMode: display, output: 'htmlAndMathml' })
    el.classList.remove('math-error')
  } catch (e) {
    el.textContent = latex || 'Empty equation'
    el.classList.add('math-error')
    el.title = (e as Error).message
  }
}

/** Ask the app to open the equation editor for the node at `pos` (or a new one). */
export function requestMathEdit(detail: { pos: number | null; latex: string; display: boolean }) {
  window.dispatchEvent(new CustomEvent('folio:edit-math', { detail }))
}

function mathNode(name: 'mathInline' | 'mathBlock', display: boolean) {
  return Node.create({
    name,
    group: display ? 'block' : 'inline',
    inline: !display,
    atom: true,
    selectable: true,
    draggable: display,
    addAttributes() {
      return {
        latex: { default: '', parseHTML: (el) => el.getAttribute('data-latex') || '', renderHTML: (a) => ({ 'data-latex': a.latex }) },
      }
    },
    parseHTML() {
      return display
        ? [{ tag: 'div[data-latex]', priority: 1000 }]
        : [{ tag: 'span[data-latex]', priority: 1000 }]
    },
    renderHTML({ node, HTMLAttributes }) {
      // Exports (getHTML) carry MathML so browsers, e-book readers and PDF show real maths.
      const el = document.createElement(display ? 'div' : 'span')
      const attrs = mergeAttributes(HTMLAttributes, { class: display ? 'math-block' : 'math-inline' })
      for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v))
      el.innerHTML = latexToMathml(node.attrs.latex, display)
      return el
    },
    renderText({ node }) {
      return display ? `\n${node.attrs.latex}\n` : node.attrs.latex
    },
    addNodeView() {
      return ({ node, getPos, editor }) => {
        const dom = document.createElement(display ? 'div' : 'span')
        dom.className = display ? 'math-block' : 'math-inline'
        dom.setAttribute('data-latex', node.attrs.latex)
        dom.contentEditable = 'false'
        renderInto(dom, node.attrs.latex, display)
        const open = () => {
          if (!editor.isEditable) return
          const pos = typeof getPos === 'function' ? getPos() : null
          requestMathEdit({ pos: pos ?? null, latex: dom.getAttribute('data-latex') || '', display })
        }
        dom.addEventListener('dblclick', open)
        return {
          dom,
          update: (updated) => {
            if (updated.type.name !== name) return false
            dom.setAttribute('data-latex', updated.attrs.latex)
            renderInto(dom, updated.attrs.latex, display)
            return true
          },
          selectNode: () => dom.classList.add('selected'),
          deselectNode: () => dom.classList.remove('selected'),
        }
      }
    },
    addKeyboardShortcuts() {
      return {
        Enter: ({ editor }) => {
          const sel = editor.state.selection as unknown as { node?: { type: { name: string }; attrs: { latex: string } }; from: number }
          if (sel.node?.type.name !== name) return false
          requestMathEdit({ pos: sel.from, latex: sel.node.attrs.latex, display })
          return true
        },
      }
    },
    addInputRules() {
      if (display) return []
      // Typing $x^2$ turns into an equation.
      return [nodeInputRule({
        find: /(?:^|\s)(\$([^$\s](?:[^$]*[^$\s])?)\$)$/,
        type: this.type,
        getAttributes: (m) => ({ latex: m[2] }),
      })]
    },
    ...(display ? {
      addCommands() {
        return {
          insertMath: (latex: string, disp: boolean) => ({ chain }) =>
            chain().insertContent({ type: disp ? 'mathBlock' : 'mathInline', attrs: { latex } }).command(({ tr, state }) => {
              if (!disp) return true
              // Put the cursor in the paragraph after the equation, so typing doesn't replace it.
              const $from = tr.selection.$from
              const at = tr.doc.nodeAt($from.pos)
              let after = at?.type.name === 'mathBlock' ? $from.pos + at.nodeSize : $from.nodeBefore?.type.name === 'mathBlock' ? $from.pos : tr.selection.to
              const next = tr.doc.nodeAt(after)
              if (!next || !next.isTextblock) tr.insert(after, state.schema.nodes.paragraph.create())
              after = Math.min(after + 1, tr.doc.content.size)
              tr.setSelection(TextSelection.near(tr.doc.resolve(after)))
              return true
            }).run(),
        }
      },
    } : {}),
  })
}

export const MathInline = mathNode('mathInline', false)
export const MathBlock = mathNode('mathBlock', true)
export const MATH_EXTENSIONS = () => [MathInline, MathBlock]

// ---------------------------------------------------------------------------
// MathML → LaTeX (for formulas read from LibreOffice files without a TeX annotation)

const OPS: Record<string, string> = {
  '∑': '\\sum', '∏': '\\prod', '∫': '\\int', '∬': '\\iint', '∮': '\\oint', '∞': '\\infty', '±': '\\pm', '∓': '\\mp', '×': '\\times', '÷': '\\div',
  '≤': '\\le', '≥': '\\ge', '≠': '\\ne', '≈': '\\approx', '≡': '\\equiv', '→': '\\to', '←': '\\leftarrow', '⇒': '\\Rightarrow', '⇔': '\\Leftrightarrow',
  '∈': '\\in', '∉': '\\notin', '⊂': '\\subset', '⊆': '\\subseteq', '∪': '\\cup', '∩': '\\cap', '∀': '\\forall', '∃': '\\exists', '∂': '\\partial', '∇': '\\nabla',
  '⋅': '\\cdot', '·': '\\cdot', '…': '\\ldots', '⋯': '\\cdots', '−': '-', '′': "'", '∘': '\\circ', '√': '\\surd', '∝': '\\propto', '∠': '\\angle',
  'α': '\\alpha', 'β': '\\beta', 'γ': '\\gamma', 'δ': '\\delta', 'ε': '\\epsilon', 'ϵ': '\\epsilon', 'ζ': '\\zeta', 'η': '\\eta', 'θ': '\\theta', 'ι': '\\iota', 'κ': '\\kappa',
  'λ': '\\lambda', 'μ': '\\mu', 'ν': '\\nu', 'ξ': '\\xi', 'π': '\\pi', 'ρ': '\\rho', 'σ': '\\sigma', 'τ': '\\tau', 'υ': '\\upsilon', 'φ': '\\phi', 'ϕ': '\\phi', 'χ': '\\chi',
  'ψ': '\\psi', 'ω': '\\omega', 'Γ': '\\Gamma', 'Δ': '\\Delta', 'Θ': '\\Theta', 'Λ': '\\Lambda', 'Ξ': '\\Xi', 'Π': '\\Pi', 'Σ': '\\Sigma', 'Φ': '\\Phi', 'Ψ': '\\Psi', 'Ω': '\\Omega',
}
const sym = (s: string) => Array.from(s).map((c) => (OPS[c] ? OPS[c] + ' ' : c)).join('').trim()
const grp = (s: string) => (s.length === 1 ? s : `{${s}}`)

export function mathmlToLatex(el: Element): string {
  const k = Array.from(el.children)
  const c = (i: number) => (k[i] ? mathmlToLatex(k[i]) : '')
  switch (el.localName) {
    case 'math': case 'mrow': case 'mstyle': case 'mpadded': case 'mphantom': case 'semantics':
      if (el.localName === 'semantics') {
        const tex = k.find((x) => x.localName === 'annotation' && /tex/i.test(x.getAttribute('encoding') || ''))
        if (tex) return tex.textContent || ''
        return k[0] ? mathmlToLatex(k[0]) : ''
      }
      return k.map(mathmlToLatex).join(' ').replace(/\s+/g, ' ').trim()
    case 'mi': case 'mn': return sym(el.textContent || '')
    case 'mo': {
      const t = el.textContent || ''
      if (t === '(' || t === ')' || t === '[' || t === ']') return t
      if (t === '{') return '\\{'
      if (t === '}') return '\\}'
      return sym(t)
    }
    case 'mtext': return `\\text{${el.textContent || ''}}`
    case 'mspace': return '\\,'
    case 'mfrac': return `\\frac{${c(0)}}{${c(1)}}`
    case 'msqrt': return `\\sqrt{${k.map(mathmlToLatex).join(' ')}}`
    case 'mroot': return `\\sqrt[${c(1)}]{${c(0)}}`
    case 'msup': return `${grp(c(0))}^${grp(c(1))}`
    case 'msub': return `${grp(c(0))}_${grp(c(1))}`
    case 'msubsup': return `${grp(c(0))}_${grp(c(1))}^${grp(c(2))}`
    case 'munder': return `${grp(c(0))}_${grp(c(1))}`
    case 'mover': {
      const acc = k[1]?.textContent || ''
      if (acc === '¯' || acc === '‾' || acc === '_') return `\\overline{${c(0)}}`
      if (acc === '^' || acc === 'ˆ') return `\\hat{${c(0)}}`
      if (acc === '→' || acc === '⃗') return `\\vec{${c(0)}}`
      if (acc === '˙' || acc === '.') return `\\dot{${c(0)}}`
      if (acc === '~' || acc === '˜') return `\\tilde{${c(0)}}`
      return `${grp(c(0))}^${grp(c(1))}`
    }
    case 'munderover': return `${grp(c(0))}_${grp(c(1))}^${grp(c(2))}`
    case 'mfenced': {
      const open = el.getAttribute('open') ?? '('
      const close = el.getAttribute('close') ?? ')'
      return `\\left${open === '{' ? '\\{' : open || '.'} ${k.map(mathmlToLatex).join(', ')} \\right${close === '}' ? '\\}' : close || '.'}`
    }
    case 'mtable':
      return `\\begin{matrix}${k.map((row) => Array.from(row.children).map(mathmlToLatex).join(' & ')).join(' \\\\ ')}\\end{matrix}`
    case 'mtd': case 'mtr': return k.map(mathmlToLatex).join(' ')
    case 'annotation': case 'annotation-xml': return ''
    default: return k.length ? k.map(mathmlToLatex).join(' ') : sym(el.textContent || '')
  }
}

// ---------------------------------------------------------------------------
// OMML (Word equations) → LaTeX

const NARY: Record<string, string> = { '∑': '\\sum', '∏': '\\prod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap' }
const FUNCS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'sinh', 'cosh', 'tanh', 'det', 'arg'])

export function ommlToLatex(el: Element): string {
  const kids = Array.from(el.children)
  const kid = (name: string) => kids.find((x) => x.localName === name)
  const val = (e: Element | undefined, prop: string) => {
    const p = e && Array.from(e.children).find((x) => x.localName === prop)
    return p ? (Array.from(p.attributes).find((a) => a.localName === 'val')?.value ?? '') : undefined
  }
  const sub = (name: string) => { const e = kid(name); return e ? ommlToLatex(e) : '' }
  switch (el.localName) {
    case 'oMathPara': return kids.filter((x) => x.localName === 'oMath').map(ommlToLatex).join(' \\\\ ')
    case 'oMath': case 'e': case 'num': case 'den': case 'sub': case 'sup': case 'deg': case 'fName': case 'lim':
      return kids.map(ommlToLatex).join('').replace(/\s+/g, ' ').trim()
    case 'r': {
      const t = kids.filter((x) => x.localName === 't').map((x) => x.textContent || '').join('')
      if (FUNCS.has(t.trim())) return `\\${t.trim()} `
      return Array.from(t).map((ch) => (OPS[ch] ? OPS[ch] + ' ' : ch === '{' ? '\\{' : ch === '}' ? '\\}' : ch)).join('')
    }
    case 'f': return val(kid('fPr'), 'type') === 'lin' ? `${sub('num')}/${sub('den')}` : `\\frac{${sub('num')}}{${sub('den')}}`
    case 'sSup': return `${grp(sub('e'))}^${grp(sub('sup'))}`
    case 'sSub': return `${grp(sub('e'))}_${grp(sub('sub'))}`
    case 'sSubSup': return `${grp(sub('e'))}_${grp(sub('sub'))}^${grp(sub('sup'))}`
    case 'sPre': return `{}_${grp(sub('sub'))}^${grp(sub('sup'))}${sub('e')}`
    case 'rad': {
      const deg = sub('deg')
      return deg ? `\\sqrt[${deg}]{${sub('e')}}` : `\\sqrt{${sub('e')}}`
    }
    case 'nary': {
      const chr = val(kid('naryPr'), 'chr') ?? '∫'
      const op = NARY[chr] || chr
      const lo = sub('sub')
      const hi = sub('sup')
      return `${op}${lo ? `_${grp(lo)}` : ''}${hi ? `^${grp(hi)}` : ''} ${sub('e')}`
    }
    case 'd': {
      const pr = kid('dPr')
      const beg = val(pr, 'begChr') ?? '('
      const end = val(pr, 'endChr') ?? ')'
      const sep = val(pr, 'sepChr') ?? ','
      const inner = kids.filter((x) => x.localName === 'e').map(ommlToLatex).join(sep === '|' ? ' \\mid ' : `${sep} `)
      const fix = (s: string) => (s === '{' ? '\\{' : s === '}' ? '\\}' : s === '' ? '.' : s === '|' ? '|' : s === '‖' ? '\\|' : s === '⟨' ? '\\langle' : s === '⟩' ? '\\rangle' : s)
      return `\\left${fix(beg)} ${inner} \\right${fix(end)}`
    }
    case 'func': return `${sub('fName')} ${sub('e')}`
    case 'limLow': return `${sub('e')}_${grp(sub('lim'))}`
    case 'limUpp': return `${sub('e')}^${grp(sub('lim'))}`
    case 'acc': {
      const chr = val(kid('accPr'), 'chr') ?? '̂'
      const cmd = { '̂': 'hat', '̃': 'tilde', '̄': 'bar', '⃗': 'vec', '̇': 'dot', '̈': 'ddot', '̆': 'breve', '̌': 'check' }[chr] || 'hat'
      return `\\${cmd}{${sub('e')}}`
    }
    case 'bar': return val(kid('barPr'), 'pos') === 'bot' ? `\\underline{${sub('e')}}` : `\\overline{${sub('e')}}`
    case 'groupChr': {
      const chr = val(kid('groupChrPr'), 'chr') ?? '⏟'
      return chr === '⏞' ? `\\overbrace{${sub('e')}}` : `\\underbrace{${sub('e')}}`
    }
    case 'box': case 'borderBox': return sub('e')
    case 'm': return `\\begin{matrix}${kids.filter((x) => x.localName === 'mr').map((r) => Array.from(r.children).filter((x) => x.localName === 'e').map(ommlToLatex).join(' & ')).join(' \\\\ ')}\\end{matrix}`
    case 'eqArr': return `\\begin{aligned}${kids.filter((x) => x.localName === 'e').map(ommlToLatex).join(' \\\\ ')}\\end{aligned}`
    case 'fPr': case 'sSupPr': case 'sSubPr': case 'naryPr': case 'dPr': case 'radPr': case 'ctrlPr': case 'rPr': case 'accPr': case 'barPr': case 'funcPr': case 'mPr': case 'eqArrPr': case 'limLowPr': case 'limUppPr': case 'sSubSupPr': case 'groupChrPr': case 'boxPr': case 'oMathParaPr':
      return ''
    default: return kids.map(ommlToLatex).join('')
  }
}
