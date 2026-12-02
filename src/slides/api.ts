// What the slide ribbon, panes and dialogs can see and do.
import type { AnimClass, AnimEffect, ChartKind, Deck, Dir, El, Fill, LayoutId, Slide, Theme } from './model'
import type { DrawKind } from './Canvas'
import type { Editing } from './store'
import type { SelState } from './richtext'

export type TextCmd =
  | { k: 'bold' | 'italic' | 'underline' | 'strike' | 'sup' | 'sub' | 'ul' | 'ol' | 'indent' | 'outdent' | 'clear' | 'grow' | 'shrink' }
  | { k: 'size'; v: number }
  | { k: 'family'; v: string }
  | { k: 'color'; v: string | null }
  | { k: 'highlight'; v: string | null }
  | { k: 'align'; v: 'left' | 'center' | 'right' | 'justify' }
  | { k: 'lineSpacing'; v: number }
  | { k: 'case'; v: 'upper' | 'lower' | 'title' | 'sentence' | 'toggle' }
  | { k: 'olType'; v: string }

export type DialogKind = 'chartData' | 'headerFooter' | 'crop' | 'alt' | 'link' | 'slideSize' | 'imageUrl' | 'palette' | 'replace' | 'about'

export interface View { thumbs: boolean; notes: boolean; grid: boolean; dark: boolean; zoom: number; fit: boolean; side: 'format' | 'anims' | null; sorter: boolean }

export interface SlidesApi {
  deck: Deck
  cur: number
  slide: Slide
  sel: string[]
  selected: El[]
  editing: Editing | null
  tableSel: [number, number, number, number] | null
  textState: SelState | null
  fonts: { label: string; value: string }[]
  draw: DrawKind | null

  update(fn: (d: Deck) => Deck, key?: string): void
  changeSlide(fn: (s: Slide) => Slide, key?: string): void
  changeSel(fn: (e: El) => El, key?: string): void
  setSel(ids: string[]): void
  setEditing(e: Editing | null): void
  setDraw(k: DrawKind | null): void
  toast(msg: string): void

  newSlide(layout?: LayoutId): void
  duplicateSlides(): void
  deleteSlides(): void
  setLayout(id: LayoutId): void
  resetSlide(): void
  toggleHidden(): void
  insertImage(): void
  insertTable(rows: number, cols: number): void
  insertChart(kind: ChartKind): void
  arrange(op: 'front' | 'back' | 'forward' | 'backward'): void
  align(op: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'hdist' | 'vdist'): void
  deleteSel(): void
  duplicateSel(): void
  clipboard(op: 'cut' | 'copy' | 'paste'): void
  textCmd(c: TextCmd): void
  applyTheme(t: Theme, keepColors?: boolean): void
  setBackground(f: Fill | null, all?: boolean): void
  addAnim(cls: AnimClass, effect: AnimEffect, dir?: Dir): void
  preview(kind: 'transition' | 'anims'): void
  startShow(from: 'start' | 'current', presenter?: boolean): void
  openDialog(kind: DialogKind): void
  view: View
  setView(p: Partial<View>): void
  setZoom(z: number | 'fit'): void
  selectAll(): void
  tableOp(op: TableOp): void
}

export type TableOp = 'rowAbove' | 'rowBelow' | 'colLeft' | 'colRight' | 'delRow' | 'delCol' | 'merge' | 'split' | 'distCols' | 'distRows'
