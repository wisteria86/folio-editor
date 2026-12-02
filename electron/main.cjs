// Electron main process: windows, native menus, and everything that touches the disk.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, screen } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')

const isDev = !!process.env.VITE_DEV_SERVER_URL
const userData = () => app.getPath('userData')
const recoveryFile = () => path.join(userData(), 'recovery.json')
const recentFile = () => path.join(userData(), 'recent.json')

let win = null
let pendingOpenPath = null // a file passed on the command line or by the OS
let allowClose = false

const OPEN_FILTERS = [
  { name: 'Documents and presentations', extensions: ['docx', 'pptx', 'ppsx', 'potx', 'odt', 'pdf', 'rtf', 'folio', 'html', 'htm', 'md', 'markdown', 'txt'] },
  { name: 'PowerPoint presentations', extensions: ['pptx', 'ppsx', 'potx'] },
  { name: 'All files', extensions: ['*'] },
]

const EXPORT_FILTERS = {
  docx: { name: 'Word document', extensions: ['docx'] },
  pptx: { name: 'PowerPoint presentation', extensions: ['pptx'] },
  odt: { name: 'OpenDocument text', extensions: ['odt'] },
  rtf: { name: 'Rich Text Format', extensions: ['rtf'] },
  epub: { name: 'E-book', extensions: ['epub'] },
  folio: { name: 'Folio document', extensions: ['folio'] },
  pdf: { name: 'PDF', extensions: ['pdf'] },
  html: { name: 'Web page', extensions: ['html'] },
  md: { name: 'Markdown', extensions: ['md'] },
  txt: { name: 'Plain text', extensions: ['txt'] },
}

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')) } catch { return fallback }
}

async function addRecent(filePath) {
  const list = (await readJson(recentFile(), [])).filter((p) => p !== filePath)
  list.unshift(filePath)
  await fs.mkdir(userData(), { recursive: true })
  await fs.writeFile(recentFile(), JSON.stringify(list.slice(0, 12)))
  app.addRecentDocument(filePath)
}

const BINARY = new Set(['docx', 'odt', 'pdf', 'pptx', 'ppsx', 'potx', 'pptm'])
const OPENABLE = /\.(docx|pptx|ppsx|potx|odt|rtf|folio|md|txt|html?)$/i

async function readDocFile(filePath, remember = true) {
  const ext = path.extname(filePath).slice(1).toLowerCase()
  const data = await fs.readFile(filePath)
  if (remember) await addRecent(filePath)
  // Binary formats travel as base64; text formats as utf8 strings.
  if (BINARY.has(ext)) return { path: filePath, name: path.basename(filePath), ext, base64: data.toString('base64') }
  return { path: filePath, name: path.basename(filePath), ext, text: data.toString('utf8') }
}

function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}

function buildMenu() {
  const isMac = process.platform === 'darwin'
  const cmd = (id) => () => send('menu', id)
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New', accelerator: 'CmdOrCtrl+N', click: cmd('new') },
        { label: 'New presentation', click: cmd('newPresentation') },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: cmd('open') },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: cmd('save') },
        { label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: cmd('saveAs') },
        { label: 'Version history…', click: cmd('history') },
        {
          label: 'Export',
          submenu: [
            { label: 'PDF…', click: cmd('export:pdf') },
            { label: 'Word (.docx)…', click: cmd('export:docx') },
            { label: 'PowerPoint (.pptx)…', click: cmd('export:pptx') },
            { label: 'OpenDocument (.odt)…', click: cmd('export:odt') },
            { label: 'Rich Text (.rtf)…', click: cmd('export:rtf') },
            { label: 'E-book (.epub)…', click: cmd('export:epub') },
            { label: 'Web page (.html)…', click: cmd('export:html') },
            { label: 'Markdown (.md)…', click: cmd('export:md') },
            { label: 'Plain text (.txt)…', click: cmd('export:txt') },
          ],
        },
        { type: 'separator' },
        { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: cmd('print') },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Command palette', accelerator: 'CmdOrCtrl+K', click: cmd('palette') },
        { label: 'Focus mode', accelerator: 'CmdOrCtrl+Shift+F', click: cmd('focus') },
        { label: 'Toolbar', click: cmd('toolbar') },
        { label: 'Toggle dark theme', click: cmd('theme') },
        { type: 'separator' },
        { label: 'Slide show from beginning', accelerator: 'F5', click: cmd('show:start') },
        { label: 'Slide show from current slide', accelerator: 'Shift+F5', click: cmd('show:current') },
        { type: 'separator' },
        { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(isDev ? [{ role: 'toggleDevTools' }] : []),
      ],
    },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'Folio',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#f4f3ef',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  })

  // Allow only what Folio uses: installed fonts (font list), the clipboard (Paste button), full screen video.
  const allowed = new Set(['local-fonts', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen'])
  win.webContents.session.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)))
  win.webContents.session.setPermissionCheckHandler((_wc, permission) => allowed.has(permission))

  // Embedded YouTube players refuse to play without a Referer, which file:// pages don't send.
  win.webContents.session.webRequest.onBeforeSendHeaders({ urls: ['*://*.youtube-nocookie.com/*', '*://*.youtube.com/*', '*://*.vimeo.com/*'] }, (details, cb) => {
    if (!details.requestHeaders.Referer) details.requestHeaders.Referer = 'https://www.youtube-nocookie.com/'
    cb({ requestHeaders: details.requestHeaders })
  })

  // Links in documents open in the system browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:|^mailto:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault()
  })

  // Right-click spelling suggestions.
  win.webContents.on('context-menu', (_e, params) => {
    const items = params.dictionarySuggestions.slice(0, 6).map((s) => ({
      label: s, click: () => win.webContents.replaceMisspelling(s),
    }))
    if (params.misspelledWord) {
      items.push({ label: 'Add to dictionary', click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord) })
      items.push({ type: 'separator' })
    }
    items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle', label: 'Paste with original formatting' })
    Menu.buildFromTemplate(items).popup()
  })

  win.on('closed', () => { if (audience && !audience.isDestroyed()) audience.close() })
  win.on('close', (e) => {
    if (allowClose) return
    e.preventDefault()
    send('app:before-close')
  })

  if (isDev) win.loadURL(process.env.VITE_DEV_SERVER_URL)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

// ---- IPC: the only doors from the page to the disk ----
ipcMain.handle('file:open-dialog', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: OPEN_FILTERS })
  if (res.canceled || !res.filePaths[0]) return null
  return readDocFile(res.filePaths[0])
})

ipcMain.handle('file:open-path', async (_e, filePath) => readDocFile(filePath))

ipcMain.handle('file:pending-open', async () => {
  const p = pendingOpenPath
  pendingOpenPath = null
  return p ? readDocFile(p) : null
})

// Write a file. If no path is given (or saveAs), ask where.
ipcMain.handle('file:save', async (_e, { path: filePath, format, data, encoding, suggestedName, saveAs }) => {
  let target = filePath
  if (!target || saveAs) {
    const res = await dialog.showSaveDialog(win, {
      defaultPath: suggestedName,
      filters: [EXPORT_FILTERS[format] || { name: format, extensions: [format] }],
    })
    if (res.canceled || !res.filePath) return null
    target = res.filePath
  }
  const buf = encoding === 'base64' ? Buffer.from(data, 'base64') : Buffer.from(data, 'utf8')
  // Write to a temp file then rename, so a crash never leaves a half-written document.
  const tmp = target + '.folio-tmp'
  await fs.writeFile(tmp, buf)
  await fs.rename(tmp, target)
  if (['docx', 'pptx', 'odt', 'rtf', 'folio'].includes(format)) await addRecent(target)
  return { path: target, name: path.basename(target) }
})

ipcMain.handle('file:export-pdf', async (_e, { suggestedName, pageSize, margins }) => {
  const res = await dialog.showSaveDialog(win, { defaultPath: suggestedName, filters: [EXPORT_FILTERS.pdf] })
  if (res.canceled || !res.filePath) return null
  const pdf = await win.webContents.printToPDF({
    pageSize: pageSize || 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    margins: margins || { marginType: 'none' },
  })
  await fs.writeFile(res.filePath, pdf)
  return { path: res.filePath, name: path.basename(res.filePath) }
})

ipcMain.handle('file:print', async () => new Promise((resolve) => {
  win.webContents.print({ printBackground: true }, (ok, reason) => resolve({ ok, reason }))
}))

ipcMain.handle('file:recent', async () => readJson(recentFile(), []))

// Mail merge: choose a folder once, then write every file into it without overwriting.
ipcMain.handle('file:save-many', async (_e, files) => {
  const res = await dialog.showOpenDialog(win, { title: 'Choose a folder for the merged files', properties: ['openDirectory', 'createDirectory'] })
  if (res.canceled || !res.filePaths[0]) return null
  const dir = res.filePaths[0]
  let written = 0
  for (const f of files) {
    const ext = path.extname(f.name)
    const stem = path.basename(f.name, ext)
    let target = path.join(dir, path.basename(f.name))
    for (let n = 2; await fs.access(target).then(() => true, () => false); n++) target = path.join(dir, `${stem} (${n})${ext}`)
    await fs.writeFile(target, f.encoding === 'base64' ? Buffer.from(f.data, 'base64') : Buffer.from(f.data, 'utf8'))
    written++
  }
  return { dir, written }
})

// Library: folders the user chose, scanned for documents.
const DOC_EXTS = new Set(['docx', 'pptx', 'odt', 'pdf', 'rtf', 'folio', 'md', 'markdown', 'txt', 'html', 'htm'])
const SKIP_DIRS = new Set(['node_modules', 'AppData', '$RECYCLE.BIN', 'System Volume Information', 'Library'])

ipcMain.handle('library:pick-folder', async () => {
  const res = await dialog.showOpenDialog(win, { title: 'Add a folder to your library', properties: ['openDirectory'] })
  return res.canceled ? null : res.filePaths[0] || null
})

ipcMain.handle('library:scan', async (_e, folders) => {
  const out = []
  async function walk(dir, depth) {
    if (out.length >= 3000 || depth > 6) return
    let entries = []
    try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { return }
    for (const ent of entries) {
      if (ent.name.startsWith('.') || ent.name.startsWith('~$')) continue
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) await walk(full, depth + 1); continue }
      const ext = path.extname(ent.name).slice(1).toLowerCase()
      if (!DOC_EXTS.has(ext)) continue
      try {
        const st = await fs.stat(full)
        out.push({ path: full, name: ent.name, ext, size: st.size, mtime: st.mtimeMs, folder: dir })
      } catch { /* vanished */ }
    }
  }
  for (const f of folders || []) await walk(f, 0)
  // Recent files outside the chosen folders still belong in the library.
  for (const p of await readJson(recentFile(), [])) {
    if (out.some((e) => e.path === p)) continue
    try {
      const st = await fs.stat(p)
      out.push({ path: p, name: path.basename(p), ext: path.extname(p).slice(1).toLowerCase(), size: st.size, mtime: st.mtimeMs, folder: path.dirname(p) })
    } catch { /* moved or deleted */ }
  }
  return out
})

// Read without touching the recent list (used to index text for search).
ipcMain.handle('library:read', async (_e, p) => readDocFile(p, false))

ipcMain.handle('file:reveal', async (_e, p) => shell.showItemInFolder(p))

// Crash recovery: the page sends a snapshot every few seconds while there are unsaved changes.
ipcMain.handle('recovery:write', async (_e, snapshot) => {
  await fs.mkdir(userData(), { recursive: true })
  await fs.writeFile(recoveryFile(), JSON.stringify(snapshot))
})
ipcMain.handle('recovery:read', async () => readJson(recoveryFile(), null))
ipcMain.handle('recovery:clear', async () => { await fs.rm(recoveryFile(), { force: true }) })

ipcMain.handle('app:confirm-close', async (_e, { dirty, name }) => {
  if (dirty) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['Save', "Don't save", 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      message: `Save changes to "${name}" before closing?`,
      detail: 'Your changes will be lost if you don’t save them.',
    })
    if (response === 2) return 'cancel'
    if (response === 0) return 'save'
    await fs.rm(recoveryFile(), { force: true }) // "Don't save" means don't offer it back next time
  }
  allowClose = true
  win.close()
  return 'closed'
})

// ---- Version history: snapshots of each document, kept beside the app's data ----
const crypto = require('node:crypto')
const versionsDir = (key) => path.join(userData(), 'versions', crypto.createHash('sha1').update(String(key)).digest('hex').slice(0, 16))
const MAX_VERSIONS = 60

ipcMain.handle('versions:list', async (_e, key) => {
  const dir = versionsDir(key)
  const index = await readJson(path.join(dir, 'index.json'), [])
  return index
})
ipcMain.handle('versions:read', async (_e, key, id) => {
  if (!/^[\w-]+$/.test(id)) return null
  return readJson(path.join(versionsDir(key), id + '.json'), null)
})
ipcMain.handle('versions:save', async (_e, key, entry, data) => {
  const dir = versionsDir(key)
  await fs.mkdir(dir, { recursive: true })
  const id = `v${Date.now()}`
  await fs.writeFile(path.join(dir, id + '.json'), JSON.stringify(data))
  let index = await readJson(path.join(dir, 'index.json'), [])
  index.unshift({ ...entry, id, date: new Date().toISOString() })
  // Keep every named version; trim the oldest automatic ones.
  const auto = index.filter((v) => !v.named)
  if (auto.length > MAX_VERSIONS) {
    const drop = new Set(auto.slice(MAX_VERSIONS).map((v) => v.id))
    for (const d of drop) await fs.rm(path.join(dir, d + '.json'), { force: true })
    index = index.filter((v) => !drop.has(v.id))
  }
  await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index))
  return id
})

// ---- Slide show on a second screen: an audience window driven by the presenter view ----
let audience = null
let showDeck = null
let showState = null
ipcMain.handle('show:displays', async () => screen.getAllDisplays().length)
ipcMain.handle('show:open', async (_e, deck, force) => {
  const displays = screen.getAllDisplays()
  const primary = screen.getDisplayNearestPoint(win.getBounds())
  const other = displays.find((d) => d.id !== primary.id)
  if (!other && !force) return { external: false }
  const target = other || primary
  showDeck = deck
  showState = null
  if (audience && !audience.isDestroyed()) audience.close()
  audience = new BrowserWindow({
    x: target.bounds.x, y: target.bounds.y, width: target.bounds.width, height: target.bounds.height,
    fullscreen: !!other, frame: !other ? true : false, backgroundColor: '#000000', title: 'Folio slide show',
    icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  audience.setMenu(null)
  audience.on('closed', () => { audience = null; send('show:input', { type: 'closed' }) })
  if (isDev) audience.loadURL(process.env.VITE_DEV_SERVER_URL + '#audience')
  else audience.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash: 'audience' })
  return { external: !!other }
})
ipcMain.handle('show:ready', async (e) => {
  if (!audience || e.sender !== audience.webContents) return
  audience.webContents.send('show:msg', { type: 'deck', deck: showDeck })
  if (showState) audience.webContents.send('show:msg', showState)
})
ipcMain.handle('show:send', async (_e, msg) => {
  if (msg && msg.type === 'state') showState = msg
  if (audience && !audience.isDestroyed()) audience.webContents.send('show:msg', msg)
})
ipcMain.handle('show:close', async () => { if (audience && !audience.isDestroyed()) audience.close(); audience = null })
ipcMain.on('show:input', (_e, msg) => send('show:input', msg))

ipcMain.handle('app:set-title', async (_e, title) => { if (win) win.setTitle(title) })

// ---- App lifecycle ----
const argFile = process.argv.slice(isDev ? 2 : 1).find((a) => OPENABLE.test(a))
if (argFile) pendingOpenPath = path.resolve(argFile)

app.on('open-file', (e, filePath) => { // macOS double-click
  e.preventDefault()
  if (win) send('open-path', filePath)
  else pendingOpenPath = filePath
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    const f = argv.find((a) => OPENABLE.test(a))
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
      if (f) send('open-path', path.resolve(f))
    }
  })
  app.whenReady().then(() => {
    buildMenu()
    createWindow()
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
}
