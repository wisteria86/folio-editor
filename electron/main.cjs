// Electron main process: windows, native menus, and everything that touches the disk.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron')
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
  { name: 'Documents', extensions: ['docx', 'folio', 'html', 'htm', 'md', 'markdown', 'txt'] },
  { name: 'All files', extensions: ['*'] },
]

const EXPORT_FILTERS = {
  docx: { name: 'Word document', extensions: ['docx'] },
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

async function readDocFile(filePath) {
  const ext = path.extname(filePath).slice(1).toLowerCase()
  const data = await fs.readFile(filePath)
  await addRecent(filePath)
  // Binary formats travel as base64; text formats as utf8 strings.
  if (ext === 'docx') return { path: filePath, name: path.basename(filePath), ext, base64: data.toString('base64') }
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
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: cmd('open') },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: cmd('save') },
        { label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: cmd('saveAs') },
        {
          label: 'Export',
          submenu: [
            { label: 'PDF…', click: cmd('export:pdf') },
            { label: 'Word (.docx)…', click: cmd('export:docx') },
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
    backgroundColor: '#f4f3ef',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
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
  if (format === 'docx' || format === 'folio') await addRecent(target)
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

ipcMain.handle('app:set-title', async (_e, title) => { if (win) win.setTitle(title) })

// ---- App lifecycle ----
const argFile = process.argv.slice(isDev ? 2 : 1).find((a) => /\.(docx|folio|md|txt|html?)$/i.test(a))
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
    const f = argv.find((a) => /\.(docx|folio|md|txt|html?)$/i.test(a))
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
