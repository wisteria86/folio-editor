// Outlines of the preset shapes (the OOXML prstGeom names), drawn as SVG paths in a w × h box.
// Unknown presets fall back to a rectangle but keep their name, so they survive a save.

export interface ShapeInfo { id: string; name: string; group: 'Lines' | 'Rectangles' | 'Basic shapes' | 'Block arrows' | 'Stars' | 'Callouts' | 'Flowchart' }

export const SHAPE_LIST: ShapeInfo[] = [
  { id: 'line', name: 'Line', group: 'Lines' },
  { id: 'arrowLine', name: 'Arrow', group: 'Lines' },
  { id: 'rect', name: 'Rectangle', group: 'Rectangles' },
  { id: 'roundRect', name: 'Rounded rectangle', group: 'Rectangles' },
  { id: 'snip1Rect', name: 'Snipped rectangle', group: 'Rectangles' },
  { id: 'round2SameRect', name: 'Round top rectangle', group: 'Rectangles' },
  { id: 'ellipse', name: 'Oval', group: 'Basic shapes' },
  { id: 'triangle', name: 'Triangle', group: 'Basic shapes' },
  { id: 'rtTriangle', name: 'Right triangle', group: 'Basic shapes' },
  { id: 'parallelogram', name: 'Parallelogram', group: 'Basic shapes' },
  { id: 'trapezoid', name: 'Trapezoid', group: 'Basic shapes' },
  { id: 'diamond', name: 'Diamond', group: 'Basic shapes' },
  { id: 'pentagon', name: 'Pentagon', group: 'Basic shapes' },
  { id: 'hexagon', name: 'Hexagon', group: 'Basic shapes' },
  { id: 'octagon', name: 'Octagon', group: 'Basic shapes' },
  { id: 'plus', name: 'Cross', group: 'Basic shapes' },
  { id: 'donut', name: 'Donut', group: 'Basic shapes' },
  { id: 'heart', name: 'Heart', group: 'Basic shapes' },
  { id: 'lightningBolt', name: 'Lightning bolt', group: 'Basic shapes' },
  { id: 'moon', name: 'Moon', group: 'Basic shapes' },
  { id: 'cloud', name: 'Cloud', group: 'Basic shapes' },
  { id: 'can', name: 'Cylinder', group: 'Basic shapes' },
  { id: 'frame', name: 'Frame', group: 'Basic shapes' },
  { id: 'rightArrow', name: 'Right arrow', group: 'Block arrows' },
  { id: 'leftArrow', name: 'Left arrow', group: 'Block arrows' },
  { id: 'upArrow', name: 'Up arrow', group: 'Block arrows' },
  { id: 'downArrow', name: 'Down arrow', group: 'Block arrows' },
  { id: 'leftRightArrow', name: 'Left-right arrow', group: 'Block arrows' },
  { id: 'chevron', name: 'Chevron', group: 'Block arrows' },
  { id: 'homePlate', name: 'Pentagon arrow', group: 'Block arrows' },
  { id: 'star4', name: '4-point star', group: 'Stars' },
  { id: 'star5', name: '5-point star', group: 'Stars' },
  { id: 'star6', name: '6-point star', group: 'Stars' },
  { id: 'star8', name: '8-point star', group: 'Stars' },
  { id: 'wedgeRectCallout', name: 'Speech rectangle', group: 'Callouts' },
  { id: 'wedgeRoundRectCallout', name: 'Speech bubble', group: 'Callouts' },
  { id: 'wedgeEllipseCallout', name: 'Speech oval', group: 'Callouts' },
  { id: 'flowChartProcess', name: 'Process', group: 'Flowchart' },
  { id: 'flowChartDecision', name: 'Decision', group: 'Flowchart' },
  { id: 'flowChartTerminator', name: 'Terminator', group: 'Flowchart' },
  { id: 'flowChartDocument', name: 'Document', group: 'Flowchart' },
  { id: 'flowChartInputOutput', name: 'Data', group: 'Flowchart' },
]

const f = (n: number) => +n.toFixed(2)
const poly = (pts: [number, number][]) => 'M' + pts.map(([x, y]) => `${f(x)},${f(y)}`).join('L') + 'Z'

function star(n: number, w: number, h: number, inner: number) {
  const pts: [number, number][] = []
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n
    const r = i % 2 ? inner : 0.5
    pts.push([w / 2 + Math.cos(a) * r * w, h / 2 + Math.sin(a) * r * h])
  }
  return poly(pts)
}
function regular(n: number, w: number, h: number, rot = -Math.PI / 2) {
  const pts: [number, number][] = []
  for (let i = 0; i < n; i++) { const a = rot + (i * 2 * Math.PI) / n; pts.push([w / 2 + Math.cos(a) * w / 2, h / 2 + Math.sin(a) * h / 2]) }
  return poly(pts)
}
const roundRect = (w: number, h: number, r: number) => {
  r = Math.min(r, w / 2, h / 2)
  return `M${r},0H${w - r}A${r},${r} 0 0 1 ${w},${r}V${h - r}A${r},${r} 0 0 1 ${w - r},${h}H${r}A${r},${r} 0 0 1 0,${h - r}V${r}A${r},${r} 0 0 1 ${r},0Z`
}

/** SVG path for a preset. `adj` uses OOXML units (1/100000 of the shorter side, mostly). */
export function shapePath(geom: string, w: number, h: number, adj: number[] = []): string {
  const ss = Math.min(w, h)
  const a = (i: number, d: number) => (adj[i] ?? d) / 100000
  switch (geom) {
    case 'line': case 'straightConnector1': case 'arrowLine': return `M0,0L${w},${h}`
    case 'ellipse': case 'flowChartConnector': return `M0,${h / 2}A${w / 2},${h / 2} 0 1 0 ${w},${h / 2}A${w / 2},${h / 2} 0 1 0 0,${h / 2}Z`
    case 'roundRect': return roundRect(w, h, ss * a(0, 16667))
    case 'flowChartAlternateProcess': return roundRect(w, h, ss * 0.1667)
    case 'flowChartTerminator': return roundRect(w, h, h / 2)
    case 'snip1Rect': { const c = ss * a(0, 16667); return poly([[0, 0], [w - c, 0], [w, c], [w, h], [0, h]]) }
    case 'round2SameRect': { const r = ss * a(0, 16667); return `M${r},0H${w - r}A${r},${r} 0 0 1 ${w},${r}V${h}H0V${r}A${r},${r} 0 0 1 ${r},0Z` }
    case 'triangle': { const x = w * a(0, 50000); return poly([[x, 0], [w, h], [0, h]]) }
    case 'rtTriangle': return poly([[0, 0], [w, h], [0, h]])
    case 'parallelogram': case 'flowChartInputOutput': { const o = geom === 'parallelogram' ? ss * a(0, 25000) : w / 5; return poly([[o, 0], [w, 0], [w - o, h], [0, h]]) }
    case 'trapezoid': { const o = ss * a(0, 25000); return poly([[o, 0], [w - o, 0], [w, h], [0, h]]) }
    case 'diamond': case 'flowChartDecision': return poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]])
    case 'pentagon': return regular(5, w, h)
    case 'hexagon': { const o = ss * a(0, 25000); return poly([[o, 0], [w - o, 0], [w, h / 2], [w - o, h], [o, h], [0, h / 2]]) }
    case 'octagon': { const o = ss * a(0, 29289); return poly([[o, 0], [w - o, 0], [w, o], [w, h - o], [w - o, h], [o, h], [0, h - o], [0, o]]) }
    case 'plus': { const o = ss * a(0, 25000); return poly([[o, 0], [w - o, 0], [w - o, o], [w, o], [w, h - o], [w - o, h - o], [w - o, h], [o, h], [o, h - o], [0, h - o], [0, o], [o, o]].map(([x, y]) => [x === o || x === w - o ? x : x, y]) as [number, number][]) }
    case 'donut': { const t = ss * a(0, 25000); return `M0,${h / 2}A${w / 2},${h / 2} 0 1 0 ${w},${h / 2}A${w / 2},${h / 2} 0 1 0 0,${h / 2}ZM${t},${h / 2}A${w / 2 - t},${h / 2 - t} 0 1 1 ${w - t},${h / 2}A${w / 2 - t},${h / 2 - t} 0 1 1 ${t},${h / 2}Z` }
    case 'frame': { const t = ss * a(0, 12500); return `M0,0H${w}V${h}H0ZM${t},${t}V${h - t}H${w - t}V${t}Z` }
    case 'heart': return `M${w / 2},${h / 4}C${w / 2},0 ${w * 0.05},${-h * 0.05} 0,${h * 0.3}C${-w * 0.02},${h * 0.6} ${w * 0.4},${h * 0.8} ${w / 2},${h}C${w * 0.6},${h * 0.8} ${w * 1.02},${h * 0.6} ${w},${h * 0.3}C${w * 0.95},${-h * 0.05} ${w / 2},0 ${w / 2},${h / 4}Z`
    case 'lightningBolt': return poly([[0.39, 0], [0.62, 0.32], [0.53, 0.36], [0.82, 0.62], [0.73, 0.66], [1, 1], [0.48, 0.71], [0.58, 0.67], [0.2, 0.47], [0.3, 0.42], [0, 0.18]].map(([x, y]) => [x * w, y * h]))
    case 'moon': return `M${w},0A${w},${h / 2} 0 0 0 ${w},${h}A${w / 2},${h / 2} 0 0 1 ${w},0Z`
    case 'cloud': case 'cloudCallout': {
      const p = (x: number, y: number) => `${f(x * w)},${f(y * h)}`
      return `M${p(0.2, 0.85)}A${f(0.17 * w)},${f(0.17 * h)} 0 0 1 ${p(0.1, 0.5)}A${f(0.17 * w)},${f(0.2 * h)} 0 0 1 ${p(0.3, 0.2)}A${f(0.2 * w)},${f(0.2 * h)} 0 0 1 ${p(0.62, 0.12)}A${f(0.18 * w)},${f(0.18 * h)} 0 0 1 ${p(0.88, 0.35)}A${f(0.15 * w)},${f(0.2 * h)} 0 0 1 ${p(0.85, 0.82)}A${f(0.2 * w)},${f(0.15 * h)} 0 0 1 ${p(0.5, 0.9)}A${f(0.18 * w)},${f(0.14 * h)} 0 0 1 ${p(0.2, 0.85)}Z`
    }
    case 'can': case 'flowChartMagneticDisk': { const e = ss * a(0, 25000) / 2; return `M0,${e}A${w / 2},${e} 0 0 1 ${w},${e}V${h - e}A${w / 2},${e} 0 0 1 0,${h - e}ZM0,${e}A${w / 2},${e} 0 0 0 ${w},${e}` }
    case 'rightArrow': { const t = h * a(0, 50000), hd = ss * a(1, 50000); return poly([[0, (h - t) / 2], [w - hd, (h - t) / 2], [w - hd, 0], [w, h / 2], [w - hd, h], [w - hd, (h + t) / 2], [0, (h + t) / 2]]) }
    case 'leftArrow': { const t = h * a(0, 50000), hd = ss * a(1, 50000); return poly([[w, (h - t) / 2], [hd, (h - t) / 2], [hd, 0], [0, h / 2], [hd, h], [hd, (h + t) / 2], [w, (h + t) / 2]]) }
    case 'upArrow': { const t = w * a(0, 50000), hd = ss * a(1, 50000); return poly([[(w - t) / 2, h], [(w - t) / 2, hd], [0, hd], [w / 2, 0], [w, hd], [(w + t) / 2, hd], [(w + t) / 2, h]]) }
    case 'downArrow': { const t = w * a(0, 50000), hd = ss * a(1, 50000); return poly([[(w - t) / 2, 0], [(w - t) / 2, h - hd], [0, h - hd], [w / 2, h], [w, h - hd], [(w + t) / 2, h - hd], [(w + t) / 2, 0]]) }
    case 'leftRightArrow': { const t = h * a(0, 50000), hd = ss * a(1, 50000); return poly([[0, h / 2], [hd, 0], [hd, (h - t) / 2], [w - hd, (h - t) / 2], [w - hd, 0], [w, h / 2], [w - hd, h], [w - hd, (h + t) / 2], [hd, (h + t) / 2], [hd, h]]) }
    case 'chevron': { const o = ss * a(0, 50000); return poly([[0, 0], [w - o, 0], [w, h / 2], [w - o, h], [0, h], [o, h / 2]]) }
    case 'homePlate': { const o = ss * a(0, 50000); return poly([[0, 0], [w - o, 0], [w, h / 2], [w - o, h], [0, h]]) }
    case 'star4': return star(4, w, h, a(0, 12500) * 1.5)
    case 'star5': return star(5, w, h, 0.19)
    case 'star6': return star(6, w, h, 0.29)
    case 'star8': return star(8, w, h, 0.38)
    case 'wedgeRectCallout': case 'wedgeRoundRectCallout': {
      const r = geom === 'wedgeRoundRectCallout' ? ss * 0.16667 : 0
      const tx = w / 2 + w * a(0, -20833), ty = h / 2 + h * a(1, 62500)
      const b = h, x1 = w * 0.2, x2 = w * 0.35
      return `M${r},0H${w - r}${r ? `A${r},${r} 0 0 1 ${w},${r}` : ''}V${b - r}${r ? `A${r},${r} 0 0 1 ${w - r},${b}` : ''}H${x2}L${f(tx)},${f(ty)}L${x1},${b}H${r}${r ? `A${r},${r} 0 0 1 0,${b - r}` : ''}V${r}${r ? `A${r},${r} 0 0 1 ${r},0` : ''}Z`
    }
    case 'wedgeEllipseCallout': {
      const tx = w / 2 + w * a(0, -20833), ty = h / 2 + h * a(1, 62500)
      const p1 = [w * 0.3, h * 0.93], p2 = [w * 0.45, h * 0.99]
      return `M${f(p2[0])},${f(p2[1])}A${w / 2},${h / 2} 0 1 0 ${f(p1[0])},${f(p1[1])}L${f(tx)},${f(ty)}Z`
    }
    case 'flowChartDocument': return `M0,0H${w}V${h * 0.83}C${w * 0.75},${h * 0.66} ${w * 0.5},${h * 1.1} 0,${h * 0.9}Z`
    case 'flowChartPredefinedProcess': return `M0,0H${w}V${h}H0ZM${w / 8},0V${h}M${w * 7 / 8},0V${h}`
    default: return `M0,0H${w}V${h}H0Z`
  }
}

export const isLineGeom = (g: string) => g === 'line' || g === 'straightConnector1' || g === 'arrowLine' || /Connector\d/.test(g)

/** A small preview path in a 24×24 box, for menus. */
export const shapeIconPath = (id: string) => shapePath(id === 'arrowLine' ? 'line' : id, 20, id.includes('Arrow') && (id === 'upArrow' || id === 'downArrow') ? 20 : id === 'line' || id === 'arrowLine' ? 20 : 16, [])
