// Charts drawn as SVG from the chart data: column, bar, line, area, pie, doughnut and scatter.
import type { ChartData, Theme } from './model'
import { fontCss, resolveColor } from './model'

const ACCENTS = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']
export const seriesColor = (c: ChartData, i: number, t: Theme) => resolveColor(c.series[i]?.color || (ACCENTS[i % 6] + (i >= 6 ? '/lm60' : '')), t)
const pointColor = (c: ChartData, i: number, t: Theme) => resolveColor(ACCENTS[i % 6] + (i >= 6 ? '/lm60' : ''), t)

function niceScale(min: number, max: number, ticks = 5) {
  if (min === max) { max = min + 1 }
  const span = max - min
  const step0 = span / ticks
  const mag = Math.pow(10, Math.floor(Math.log10(step0)))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || step0
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const out: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(10))
  return { lo, hi, ticks: out }
}
const fmt = (v: number) => Math.abs(v) >= 1000 ? v.toLocaleString() : `${+v.toFixed(2)}`

export function ChartSvg({ chart, w, h, theme }: { chart: ChartData; w: number; h: number; theme: Theme }) {
  const ink = resolveColor(chart.text?.color || 'tx1', theme)
  const muted = resolveColor('tx1/lm50/lo50', theme)
  const grid = resolveColor('tx1/lm15/lo85', theme)
  const fs = (chart.text?.size || 12) * 1.333
  const family = fontCss(chart.text?.family, theme)
  const titleH = chart.title ? fs * 2 : 0
  const pie = chart.kind === 'pie' || chart.kind === 'doughnut'
  const legendItems = pie ? chart.categories.map((n, i) => ({ n, c: pointColor(chart, i, theme) })) : chart.series.map((s, i) => ({ n: s.name, c: seriesColor(chart, i, theme) }))
  const legendSide = chart.legend === 'right'
  const legendH = chart.legend === 'bottom' || chart.legend === 'top' ? fs * 1.8 : 0
  const legendW = legendSide ? Math.min(w * 0.3, Math.max(...legendItems.map((l) => l.n.length)) * fs * 0.6 + fs * 2) : 0
  const plot = { x: 8, y: titleH + (chart.legend === 'top' ? legendH : 0) + 6, w: w - 16 - legendW, h: h - titleH - legendH - 14 }

  const legend = chart.legend === 'none' ? null : legendSide ? (
    <g>{legendItems.map((l, i) => (
      <g key={i} transform={`translate(${w - legendW + 4}, ${plot.y + plot.h / 2 - (legendItems.length * fs * 1.5) / 2 + i * fs * 1.5})`}>
        <rect width={fs * 0.8} height={fs * 0.8} fill={l.c} /><text x={fs * 1.2} y={fs * 0.75} fontSize={fs} fill={ink}>{l.n}</text>
      </g>
    ))}</g>
  ) : (() => {
    const widths = legendItems.map((l) => l.n.length * fs * 0.58 + fs * 2.2)
    const total = widths.reduce((a, b) => a + b, 0)
    let x = (w - total) / 2
    const y = chart.legend === 'top' ? titleH + 4 : h - legendH + 4
    return <g>{legendItems.map((l, i) => { const gx = x; x += widths[i]; return (
      <g key={i} transform={`translate(${gx}, ${y})`}><rect width={fs * 0.8} height={fs * 0.8} fill={l.c} /><text x={fs * 1.2} y={fs * 0.75} fontSize={fs} fill={ink}>{l.n}</text></g>
    ) })}</g>
  })()

  let body: React.ReactNode = null
  if (pie) {
    const vals = (chart.series[0]?.values || []).map((v) => Math.max(0, v || 0))
    const total = vals.reduce((a, b) => a + b, 0) || 1
    const r = Math.max(4, Math.min(plot.w, plot.h) / 2 - 4)
    const cx = plot.x + plot.w / 2, cy = plot.y + plot.h / 2
    const ir = chart.kind === 'doughnut' ? r * 0.55 : 0
    let ang = -Math.PI / 2
    body = <g>{vals.map((v, i) => {
      const a0 = ang, a1 = ang + (v / total) * Math.PI * 2
      ang = a1
      const large = a1 - a0 > Math.PI ? 1 : 0
      const p = (a: number, rr: number) => `${cx + Math.cos(a) * rr},${cy + Math.sin(a) * rr}`
      const d = v >= total ? (ir ? `M${p(0, r)}A${r},${r} 0 1 1 ${p(Math.PI, r)}A${r},${r} 0 1 1 ${p(0, r)}ZM${p(0, ir)}A${ir},${ir} 0 1 0 ${p(Math.PI, ir)}A${ir},${ir} 0 1 0 ${p(0, ir)}Z` : `M${p(0, r)}A${r},${r} 0 1 1 ${p(Math.PI, r)}A${r},${r} 0 1 1 ${p(0, r)}Z`)
        : ir ? `M${p(a0, r)}A${r},${r} 0 ${large} 1 ${p(a1, r)}L${p(a1, ir)}A${ir},${ir} 0 ${large} 0 ${p(a0, ir)}Z` : `M${cx},${cy}L${p(a0, r)}A${r},${r} 0 ${large} 1 ${p(a1, r)}Z`
      const mid = (a0 + a1) / 2, lr = ir ? (r + ir) / 2 : r * 0.65
      return <g key={i}>
        <path d={d} fill={pointColor(chart, i, theme)} stroke={resolveColor('bg1', theme)} strokeWidth={1.5} fillRule="evenodd" />
        {chart.labels && v > 0 && <text x={cx + Math.cos(mid) * lr} y={cy + Math.sin(mid) * lr} fontSize={fs} fill="#fff" textAnchor="middle" dominantBaseline="middle">{Math.round((v / total) * 100)}%</text>}
      </g>
    })}</g>
  } else if (chart.series.length) {
    const horizontal = chart.kind === 'bar'
    const n = chart.categories.length || Math.max(...chart.series.map((s) => s.values.length))
    const stacked = chart.grouping !== 'clustered' && chart.kind !== 'line' && chart.kind !== 'scatter'
    const percent = chart.grouping === 'percent' && stacked
    const totals = Array.from({ length: n }, (_, i) => chart.series.reduce((a, s) => a + Math.abs(s.values[i] || 0), 0) || 1)
    let min = 0, max = 0
    for (let i = 0; i < n; i++) {
      if (stacked) { let pos = 0, neg = 0; chart.series.forEach((s) => { const v = (s.values[i] || 0) / (percent ? totals[i] / 100 : 1); if (v >= 0) pos += v; else neg += v }); max = Math.max(max, pos); min = Math.min(min, neg) }
      else chart.series.forEach((s) => { const v = s.values[i] || 0; max = Math.max(max, v); min = Math.min(min, v) })
    }
    if (percent) { max = Math.min(max, 100) }
    const sc = niceScale(min, max)
    const labelW = Math.max(...sc.ticks.map((t) => fmt(t).length)) * fs * 0.6 + 8
    const catLabelW = horizontal ? Math.min(plot.w * 0.3, Math.max(...chart.categories.map((c) => c.length)) * fs * 0.58 + 8) : 0
    const area = horizontal
      ? { x: plot.x + catLabelW, y: plot.y, w: plot.w - catLabelW - 8, h: plot.h - fs * 1.6 }
      : { x: plot.x + labelW, y: plot.y + 4, w: plot.w - labelW - 4, h: plot.h - fs * 1.8 - 4 }
    const val = (v: number) => horizontal ? area.x + ((v - sc.lo) / (sc.hi - sc.lo)) * area.w : area.y + area.h - ((v - sc.lo) / (sc.hi - sc.lo)) * area.h
    const band = (horizontal ? area.h : area.w) / n
    const parts: React.ReactNode[] = []
    // Grid and value axis
    sc.ticks.forEach((t, i) => {
      const p = val(t)
      parts.push(horizontal
        ? <g key={`t${i}`}>{chart.gridlines !== false && <line x1={p} x2={p} y1={area.y} y2={area.y + area.h} stroke={grid} />}<text x={p} y={area.y + area.h + fs * 1.2} fontSize={fs} fill={muted} textAnchor="middle">{fmt(t)}{percent ? '%' : ''}</text></g>
        : <g key={`t${i}`}>{chart.gridlines !== false && <line x1={area.x} x2={area.x + area.w} y1={p} y2={p} stroke={grid} />}<text x={area.x - 6} y={p + fs * 0.35} fontSize={fs} fill={muted} textAnchor="end">{fmt(t)}{percent ? '%' : ''}</text></g>)
    })
    // Category labels
    chart.categories.forEach((c, i) => {
      const mid = (horizontal ? area.y : area.x) + band * (i + 0.5)
      parts.push(horizontal
        ? <text key={`c${i}`} x={area.x - 6} y={mid + fs * 0.35} fontSize={fs} fill={muted} textAnchor="end">{c}</text>
        : <text key={`c${i}`} x={mid} y={area.y + area.h + fs * 1.3} fontSize={fs} fill={muted} textAnchor="middle">{c.length > 18 && band < fs * 9 ? c.slice(0, Math.max(3, Math.floor(band / (fs * 0.6)))) + '…' : c}</text>)
    })
    const zero = val(Math.max(sc.lo, Math.min(0, sc.hi)))
    if (chart.kind === 'column' || chart.kind === 'bar') {
      const gap = band * 0.25
      const bw = stacked ? band - gap * 2 : (band - gap * 2) / chart.series.length
      const acc = Array.from({ length: n }, () => ({ pos: 0, neg: 0 }))
      chart.series.forEach((s, si) => {
        const col = seriesColor(chart, si, theme)
        for (let i = 0; i < n; i++) {
          let v = s.values[i] || 0
          if (percent) v = (v / totals[i]) * 100
          let from = 0
          if (stacked) { if (v >= 0) { from = acc[i].pos; acc[i].pos += v } else { from = acc[i].neg; acc[i].neg += v } }
          const a = val(from), b = val(from + v)
          const off = (horizontal ? area.y : area.x) + band * i + gap + (stacked ? 0 : bw * si)
          const lo = Math.min(a, b), len = Math.abs(b - a)
          parts.push(horizontal
            ? <rect key={`b${si}-${i}`} x={lo} y={off} width={len} height={bw} fill={col} />
            : <rect key={`b${si}-${i}`} x={off} y={lo} width={bw} height={len} fill={col} />)
          if (chart.labels) parts.push(horizontal
            ? <text key={`l${si}-${i}`} x={Math.max(a, b) + 4} y={off + bw / 2 + fs * 0.35} fontSize={fs * 0.9} fill={ink}>{fmt(s.values[i] || 0)}</text>
            : <text key={`l${si}-${i}`} x={off + bw / 2} y={lo - 4} fontSize={fs * 0.9} fill={ink} textAnchor="middle">{fmt(s.values[i] || 0)}</text>)
        }
      })
    } else {
      const acc = Array.from({ length: n }, () => 0)
      chart.series.forEach((s, si) => {
        const col = seriesColor(chart, si, theme)
        const pts = Array.from({ length: n }, (_, i) => {
          let v = s.values[i] || 0
          if (percent) v = (v / totals[i]) * 100
          const base = stacked ? acc[i] : 0
          if (stacked) acc[i] += v
          return { x: area.x + band * (i + 0.5), y: val(base + v), y0: val(base) }
        })
        const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join('')
        if (chart.kind === 'area') parts.push(<path key={`a${si}`} d={`${line}L${pts[pts.length - 1].x},${pts[pts.length - 1].y0}${[...pts].reverse().map((p) => `L${p.x},${p.y0}`).join('')}Z`} fill={col} opacity={0.75} />)
        else parts.push(<path key={`p${si}`} d={line} fill="none" stroke={col} strokeWidth={2.5} strokeLinejoin="round" style={chart.kind === 'scatter' ? { display: 'none' } : undefined} />)
        if (chart.markers || chart.kind === 'scatter') pts.forEach((p, i) => parts.push(<circle key={`m${si}-${i}`} cx={p.x} cy={p.y} r={4} fill={col} />))
        if (chart.labels) pts.forEach((p, i) => parts.push(<text key={`v${si}-${i}`} x={p.x} y={p.y - 8} fontSize={fs * 0.9} fill={ink} textAnchor="middle">{fmt(s.values[i] || 0)}</text>))
      })
    }
    parts.push(horizontal ? <line key="axis" x1={zero} x2={zero} y1={area.y} y2={area.y + area.h} stroke={muted} /> : <line key="axis" x1={area.x} x2={area.x + area.w} y1={zero} y2={zero} stroke={muted} />)
    body = <g>{parts}</g>
  }

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ fontFamily: family, overflow: 'visible', display: 'block' }}>
      {chart.title && <text x={w / 2} y={fs * 1.4} fontSize={fs * 1.4} fill={ink} textAnchor="middle">{chart.title}</text>}
      {body}
      {legend}
    </svg>
  )
}
