# Folio

A calm, offline word processor for your own computer. Opens and saves Word (.docx) files and exports to PDF, HTML, Markdown and plain text. There are no accounts and no cloud, and nothing leaves your machine.

## What's in this first version

- **Writing first:** the page is the screen. A small toolbar appears when you select text (style, size, bold/italic/underline/strike, colours, highlight, link).
- **`/` menu:** type `/` on an empty line to insert headings, lists, quotes, code, tables, images, page breaks, dividers or today's date.
- **Command palette:** `Ctrl+K` (`⌘K` on a Mac) finds any command by name ("export pdf", "landscape", "merge cells").
- **Side panels:** a live outline of your headings on the left. On the right are style chips, font, alignment, line spacing, table tools, page size, orientation and margins.
- **Word files:** opens .docx with headings, fonts, colours, sizes, alignment, lists, tables (including merged cells), images, links, page breaks and page setup. Anything it can't show yet (headers/footers, footnotes, comments, shapes) is listed in a banner when the file opens.
- **Export:** PDF (matches the page on screen), .docx, .html, .md, .txt, and the lossless `.folio` format.
- **Safety:** autosave recovery copies every 5 seconds while you have unsaved changes, atomic saves, and a prompt before closing with unsaved work.
- **Also:** find and replace (with regex), focus mode, dark theme, zoom, spell check with right-click suggestions, drag-and-drop for images and documents, and clean paste (pasted text takes your document's style; there's a toggle to keep the source formatting).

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
| Link | Ctrl+L |
| Focus mode | Ctrl+Shift+F |
| Show/hide outline, styles panel | Ctrl+Shift+O, Ctrl+Shift+I |

On a Mac, use ⌘ instead of Ctrl.

## How it's built

- `electron/main.cjs`: the window, native menus, and all file access (open, save, PDF, recovery).
- `electron/preload.cjs`: the narrow bridge the page uses to reach the disk.
- `src/App.tsx`: the app shell. `src/components/` holds the toolbar, `/` menu, palette, outline, inspector and find bar.
- `src/lib/extensions.ts`: the editor schema (Tiptap / ProseMirror).
- `src/lib/docxImport.ts` and `src/lib/docxExport.ts`: Word import and export.
- `src/lib/formats.ts`: .folio, HTML, Markdown and plain text.

## Next up (v1)

ODT and RTF export, headers and footers, comments, local version history, templates, and true page-by-page layout.
