# Folio

A calm, offline word processor and presentation editor for your own computer. Opens and saves Word (.docx), PowerPoint (.pptx), OpenDocument (.odt) and Rich Text (.rtf) files, and exports to PDF, HTML, Markdown and plain text. There are no accounts and no cloud, and nothing leaves your machine.

## Features

- **Real pages:** the document is laid out page by page on screen, the same as it prints. Text that would run past the bottom margin moves to the next sheet, and page breaks start a new page.
- **Writing first:** the page is the screen. A small toolbar appears when you select text (style, size, bold/italic/underline/strike, colours, highlight, link).
- **`/` menu:** type `/` on an empty line to insert headings, lists, quotes, code, tables, images, page breaks, dividers or today's date.
- **Command palette:** `Ctrl+K` (`⌘K` on a Mac) finds any command by name ("export pdf", "landscape", "merge cells").
- **Side panels:** a live outline of your headings on the left. On the right are style chips, font, alignment, line spacing, table tools, page size, orientation and margins.
- **Word files:** opens .docx with headings, fonts, colours, sizes, alignment, lists, tables (including merged cells), images, links, page breaks and page setup. Headers, footers and footnotes come across too. Comments and replies come across as well. Anything it can't show yet (shapes, charts) is listed in a banner when the file opens.
- **Other formats:** opens and saves .odt (LibreOffice, Google Docs, Pages) and .rtf (WordPad, TextEdit), keeping headings, formatting, lists, tables, images, footnotes, headers and footers. Comments go out in both, and come back in from .odt.
- **Export:** PDF (matches the page on screen), .docx, .odt, .rtf, .epub (e-book, one chapter per Heading 1), .html, .md, .txt, and the lossless `.folio` format.
- **Comments:** select text and press `Ctrl+Alt+M`. Threads have replies and can be resolved, and they round-trip through Word files.
- **Version history:** every save keeps a version on your computer, and you can name versions, preview them and restore them (`Ctrl+Alt+Shift+H`).
- **Track changes:** `Ctrl+Shift+E` turns on suggesting. New text is underlined in green and deleted text is struck through in red, and each change can be accepted or rejected from the Changes tab. Word files keep them as real revisions in both directions; other formats get the text with changes accepted.
- **Equations:** `Alt+=` (or type `$x^2$`) opens an equation editor with a live preview. Equations are real equations in Word and LibreOffice, MathML in web pages and e-books, and `$…$` in Markdown.
- **Templates:** `Ctrl+N` offers a blank page, letter, résumé, report, meeting notes, essay and memo.
- **Safety:** autosave recovery copies every 5 seconds while you have unsaved changes, atomic saves, and a prompt before closing with unsaved work.
- **Formatting toolbar:** one quiet row with style, font, size, bold/italic/underline/strike, super/subscript, text colour and highlight (with custom colours), change case, alignment, lists, indents and inserts. Hide it with `Ctrl+Shift+T`.
- **Paragraphs:** left indent, first-line and hanging indents, space before/after, line spacing, and a format painter.
- **Lists:** bullets (disc, circle, square), numbering (1, a, A, i, I, with a custom start number) and checklists.
- **Tables:** a size picker, rows and columns, merge and split, header row and column, cell shading, vertical alignment, borders (all, outside, rows, none) and resizable columns.
- **Headers and footers:** with `{page}`, `{pages}`, `{title}` and `{date}`, optionally hidden on the first page. Page numbers are real in PDF, print and Word.
- **Footnotes:** `Ctrl+Alt+F` inserts one, and you type the note right under the text. They renumber themselves, and they are real footnotes in Word files.
- **Also:** an automatic table of contents, a symbol picker, image resizing and alignment with alt text, Legal paper size, find and replace (with regex), focus mode, dark theme, zoom, spell check with right-click suggestions, drag-and-drop for images and documents, and clean paste (pasted text takes your document's style; there's a toggle to keep the source formatting).

### New in 1.3: presentations

- **Open, edit and save PowerPoint files.** Folio opens .pptx (and .ppsx/.potx) with their themes, layouts, placeholders, text formatting, bullets and numbering, shapes, pictures (with cropping), tables, charts, SmartArt (as shapes), speaker notes, slide backgrounds, transitions and animations, and saves them back as .pptx. `File › New presentation` (or `Ctrl+N › New presentation…`) starts one from ten built-in themes.
- **A PowerPoint-style ribbon:** Home, Insert, Design, Transitions, Animations, Slide Show and View, plus Shape, Picture, Table and Chart tabs when you select one.
- **Slides:** thumbnails you can drag to reorder (or multi-select with Ctrl/Shift), 12 layouts, duplicate, hide, reset, a slide sorter, and speaker notes under the slide.
- **Objects:** text boxes, 40 shapes and lines with arrowheads, pictures, tables (merge and split, styles, banded rows), charts (column, bar, line, area, pie, doughnut, scatter) with a data sheet. Move with smart guides, resize, rotate, flip, align and distribute, order, nudge with the arrow keys, copy and paste between slides and presentations.
- **Design:** themes, colour palettes, font pairs, slide size (16:9, 4:3 and more), backgrounds (colour, gradient, picture), header and footer with slide numbers and date, and a Format pane for exact fill, line, effects, size and position.
- **Transitions and animations:** fade, push, wipe, split, cover, uncover, zoom, circle, dissolve and flip transitions with timing and auto-advance; entrance, emphasis and exit animations with an Animation pane to reorder, time and preview them.
- **Slide Show:** full screen from the beginning (`F5`) or the current slide (`Shift+F5`), with a laser pointer (`L`), black/white screen (`B`/`W`), a slide grid (`G`), and typing a number then Enter to jump. **Presenter view** (`Alt+F5`) shows your notes, the next slide and a timer; with a second screen the audience sees the slides there.
- **Export:** PDF (one slide per page, at the slide's size), notes pages as PDF, the current slide as a PNG picture, the outline as text, and print.

### New in 1.2

- **Open and edit PDFs.** Folio rebuilds a PDF's text as editable paragraphs, headings, lists, tables and pictures, and drops repeated headers, footers and page numbers. Scanned PDFs come in as page pictures.
- **Paste that doesn't break.** Pasting from Word, Google Docs, web pages, PDFs and e-mail keeps headings, lists (with nesting), tables, highlights and links, and cleans up the junk. A chip after each paste switches between keeping the source formatting, matching this document, or text only.
- **Document checker.** Finds double spaces, repeated words, skipped heading levels, fake headings, mixed fonts, broken cross-references, pictures without alt text and more. Fix one, or fix them all.
- **Fill-in fields and mail merge.** Type `{{Name}}` to make a field. Fill fields in once, or merge with a CSV or rows pasted from Excel or Google Sheets into one document (a page each) or a file per row.
- **Library.** Every document in the folders you choose, plus recent files, with full-text search inside them and pins.
- **Drag sections in the outline.** Moving a heading moves its whole section.
- **Read aloud** with the sentence highlighted, speed and voice controls.
- **Table maths.** Formulas in table cells (`=SUM(ABOVE)`, `=B2*C2`) that recalculate, and an inline calculator: type `12*4.5=` and the answer appears.
- **Writing goals.** Word goal per document, words written today, a focus timer and readability (score, grade, long sentences, reading time).
- **Compare versions** side by side or inline, word by word.
- Fixes: pictures no longer spill across page gaps or make pages jump; wrapped pictures really wrap; resize handles show only on the picture you're working with.

### New in 1.1

- **Ribbon:** one tidy row per tab (Home, Insert, Design, Layout, References, Review, View and Add-ons), with less-used options in dropdowns. Table, Picture, Shape and Text box tabs appear when you select one of those. Hide it with the arrow at the right, or double-click a tab. On narrow windows it wraps to a second row.
- **Panes:** the outline and the side pane (format, comments and changes) open and close from the status bar, and Folio remembers your choice. The side pane starts closed, since the ribbon has every format command.
- **Every text option:** a full Font dialog with these options:
  - underline styles and underline colour
  - double strikethrough, small caps and all caps
  - character spacing, scale and raised or lowered position
  - hidden text
  - shadow, outline, emboss and engrave
  - text shading

  A full colour picker covers theme colours, standard colours, recent colours and any custom colour.
- **Paragraph dialog:** right indent, borders and shading, keep with next, keep lines together, and page break before.
- **Styles you make:** create styles from a selection or from scratch, edit and delete them in Manage Styles, and choose whether a style is kept for this document or for every new document. Styles are saved inside .folio and .docx files and come back when you open them.
- **Themes:** pick from nine app themes or make your own colours and font for Folio itself. Document themes change the fonts and colours of headings and body text in one click, and you can save any document's look as a reusable theme. You can share both kinds as `.folio-theme` files.
- **Add-ons:** make your own quick formats, text snippets or small scripts, give them a keyboard shortcut, and run them from the ribbon or `Ctrl+K`. They can be shared as `.folio-addon` files, and examples are included.
- **Insert:** pictures (from a file or a link, with wrap, rotate, flip and crop), videos and audio (from a file, YouTube or Vimeo), shapes, text boxes, bookmarks, cross-references, columns and drop caps.
- **Lists:** legal numbering (1.1.1), 01, 02, …, custom bullet symbols and real tab stops.
- **Page setup:** per-side margins, custom paper sizes, a page colour, a text watermark and a page border.
- **Tables:** ready-made table styles with banded rows, border colours and table alignment.
- **Long paragraphs and tables** now split across pages on screen too, keeping at least two lines together.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev        # opens the desktop app with live reload
```

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run dev:web` | Runs the editor in a normal browser at http://localhost:5173 (no native menus or file dialogs) |
| `npm run build` | Type-checks and builds the app into `dist/` |
| `npm start` | Runs the built app |
| `npm run dist` | Builds an installer for your system into `release/` (.exe on Windows, .dmg on macOS, AppImage on Linux) |

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Command palette | Ctrl+K |
| Open / Save / Save as | Ctrl+O / Ctrl+S / Ctrl+Shift+S |
| Find and replace | Ctrl+F |
| Heading 1–4 / body text | Ctrl+Alt+1…4 / Ctrl+Alt+0 |
| Page break | Ctrl+Enter |
| Increase / decrease indent | Ctrl+M / Ctrl+Shift+M |
| Footnote | Ctrl+Alt+F |
| Toggle case | Shift+F3 |
| Show/hide toolbar | Ctrl+Shift+T |
| Link | Ctrl+L |
| Focus mode | Ctrl+Shift+F |
| Show/hide outline, styles panel | Ctrl+Shift+O, Ctrl+Shift+I |

On a Mac, use ⌘ instead of Ctrl.

In presentations:

| Action | Shortcut |
| --- | --- |
| New slide / duplicate | Ctrl+M / Ctrl+D |
| Slide show from start / from this slide | F5 / Shift+F5 |
| Presenter view | Alt+F5 |
| Edit the selected box | Enter or F2 (Esc to stop) |
| Nudge / fine nudge | Arrow keys / Ctrl+arrow keys |
| Bring forward / send backward | Ctrl+] / Ctrl+[ (add Shift for front/back) |
| Bigger / smaller text | Ctrl+] / Ctrl+[ while typing |
| Find and replace | Ctrl+H |

## How it's built

- `electron/main.cjs`: the window, native menus, and all file access (open, save, PDF, recovery).
- `electron/preload.cjs`: the narrow bridge the page uses to reach the disk.
- `src/App.tsx`: the app shell. `src/components/` holds the toolbar, `/` menu, palette, outline, inspector and find bar.
- `src/lib/extensions.ts`: the editor schema (Tiptap / ProseMirror).
- `src/lib/docxImport.ts` and `src/lib/docxExport.ts`: Word import and export.
- `src/lib/odtImport.ts`, `odtExport.ts`, `rtfImport.ts`, `rtfExport.ts`: OpenDocument and Rich Text.
- `src/lib/formats.ts`: .folio, HTML, Markdown and plain text.
- `src/slides/`: presentation mode. `SlidesApp.tsx` is its shell, `Canvas.tsx` the slide being edited, `SlideRibbon.tsx` the ribbon, `Show.tsx` the slide show and presenter view, and `pptxImport.ts` / `pptxExport.ts` read and write PowerPoint files.

## Known limits

In presentations, grouped shapes are ungrouped on open, SmartArt comes in as separate shapes, videos and sounds come in as their preview picture, EMF/WMF pictures show as blank boxes, and motion-path animations are left out. Other animation effects Folio doesn't have play as Fade (or Pulse for emphasis). The banner lists what changed when a file opens.

Charts in Word files are left out, and the banner says so when a file opens. Watermarks are exported to Word and PDF only, drop caps don't carry into Word, and RTF files leave out shapes. Videos are links in Word, ODT and RTF.
