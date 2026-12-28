import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  ipcMain,
  nativeImage,
  screen,
  session,
  shell,
  type MenuItemConstructorOptions
} from 'electron'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, stat, unlink, writeFile, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { onnxAvailable, removeBackgroundBuffer } from './backgroundRemoval'
import { IPC } from '../shared/ipc'
import { DEFAULT_PET_SETTINGS, MAX_MODEL_INPUT_BYTES } from '../shared/constants'
import { translate, type MessageKey } from '../shared/i18n'
import type {
  Capabilities,
  ImportFileResult,
  Language,
  PetAnimation,
  PetCommand,
  PetEnergy,
  PetGame,
  PetPack,
  PetSettings,
  PetSummary,
  RemoveBackgroundResult,
  SavePetResult,
  UndoResult
} from '../shared/types'

const APP_NAME = 'PetStitch'
const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)

app.setName(APP_NAME)

let petWindow: BrowserWindow | null = null
let studioWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let lastImport: { source: string; dest: string } | null = null
let petOpacity = DEFAULT_PET_SETTINGS.opacity
let currentLanguage: Language = DEFAULT_PET_SETTINGS.language

function mt(key: MessageKey, vars?: Record<string, string | number>): string {
  return translate(currentLanguage, key, vars)
}

interface AppSettings {
  activePetId: string | null
  petSettings: PetSettings
}

const PET_ENERGIES: PetEnergy[] = ['calm', 'normal', 'playful']
const LANGUAGES: Language[] = ['zh', 'en']

function normalizePetSettings(input: unknown): PetSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<PetSettings>
  const opacity =
    typeof raw.opacity === 'number' && Number.isFinite(raw.opacity)
      ? Math.min(1, Math.max(0.25, Math.round(raw.opacity * 100) / 100))
      : DEFAULT_PET_SETTINGS.opacity
  const size =
    typeof raw.size === 'number' && Number.isFinite(raw.size)
      ? Math.min(1.6, Math.max(0.5, Math.round(raw.size * 100) / 100))
      : DEFAULT_PET_SETTINGS.size
  const energy: PetEnergy =
    typeof raw.energy === 'string' && (PET_ENERGIES as string[]).includes(raw.energy)
      ? raw.energy
      : DEFAULT_PET_SETTINGS.energy
  return {
    opacity,
    size,
    autoWander: typeof raw.autoWander === 'boolean' ? raw.autoWander : DEFAULT_PET_SETTINGS.autoWander,
    allowSleep: typeof raw.allowSleep === 'boolean' ? raw.allowSleep : DEFAULT_PET_SETTINGS.allowSleep,
    energy,
    mischief: typeof raw.mischief === 'boolean' ? raw.mischief : DEFAULT_PET_SETTINGS.mischief,
    language:
      typeof raw.language === 'string' && (LANGUAGES as string[]).includes(raw.language)
        ? (raw.language as Language)
        : DEFAULT_PET_SETTINGS.language
  }
}

function rendererDir(): string {
  return path.join(__dirname, '../renderer')
}

function preloadPath(): string {
  return path.join(__dirname, '../preload/index.js')
}

function resourcePath(...parts: string[]): string {
  if (app.isPackaged) return path.join(process.resourcesPath, ...parts)
  return path.join(app.getAppPath(), 'resources', ...parts)
}

function modelPath(): string {
  return resourcePath('models', 'u2netp.onnx')
}

function petsDir(): string {
  return path.join(app.getPath('userData'), 'pets')
}

function inboxDir(): string {
  return path.join(app.getPath('userData'), 'inbox')
}

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

async function ensureDirs(): Promise<void> {
  await mkdir(petsDir(), { recursive: true })
  await mkdir(inboxDir(), { recursive: true })
}

function loadPage(win: BrowserWindow, page: 'pet.html' | 'studio.html'): void {
  if (isDev) {
    void win.loadURL(`${process.env.VITE_DEV_SERVER_URL}/${page}`)
  } else {
    void win.loadFile(path.join(rendererDir(), page))
  }
}

function isInside(parent: string, target: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(target))
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

function safeId(id: string): string {
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(id)) throw new Error(mt('error.badId'))
  return id
}

function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[^\w.\- \u4e00-\u9fa5]/g, '_').slice(0, 120)
  return base || 'file'
}

async function uniqueDestination(dir: string, fileName: string): Promise<string> {
  const ext = path.extname(fileName)
  const stem = fileName.slice(0, fileName.length - ext.length)
  let candidate = path.join(dir, fileName)
  let index = 1
  while (existsSync(candidate)) {
    candidate = path.join(dir, `${stem}-${index}${ext}`)
    index += 1
  }
  return candidate
}

async function readSettings(): Promise<AppSettings> {
  try {
    const raw = JSON.parse(await readFile(settingsPath(), 'utf8')) as {
      activePetId?: unknown
      petSettings?: unknown
    }
    return {
      activePetId: typeof raw.activePetId === 'string' ? raw.activePetId : null,
      petSettings: normalizePetSettings(raw.petSettings)
    }
  } catch {
    return { activePetId: null, petSettings: { ...DEFAULT_PET_SETTINGS } }
  }
}

async function writeSettings(settings: AppSettings): Promise<void> {
  await writeFile(settingsPath(), JSON.stringify(settings, null, 2), 'utf8')
}

async function updateSettings(patch: {
  activePetId?: string | null
  petSettings?: Partial<PetSettings>
}): Promise<AppSettings> {
  const current = await readSettings()
  const next: AppSettings = {
    activePetId: patch.activePetId !== undefined ? patch.activePetId : current.activePetId,
    petSettings: patch.petSettings
      ? normalizePetSettings({ ...current.petSettings, ...patch.petSettings })
      : current.petSettings
  }
  await writeSettings(next)
  return next
}

function applyPetOpacity(opacity: number): void {
  petOpacity = opacity
  if (!petWindow || petWindow.isDestroyed()) return
  try {
    petWindow.setOpacity(opacity)
  } catch {
    // Opacity is not supported on every platform; ignore and keep the setting.
  }
}

async function updatePetSettings(patch: Partial<PetSettings>): Promise<PetSettings> {
  const next = (await updateSettings({ petSettings: patch })).petSettings
  const languageChanged = next.language !== currentLanguage
  currentLanguage = next.language
  applyPetOpacity(next.opacity)
  sendPetCommand({ type: 'settings', settings: next })
  studioWindow?.webContents.send(IPC.petSettingsChanged, next)
  if (languageChanged) refreshTrayMenu()
  return next
}

async function readPet(id: string): Promise<PetPack | null> {
  try {
    safeId(id)
    const raw = await readFile(path.join(petsDir(), id, 'pet.json'), 'utf8')
    const pack = JSON.parse(raw) as PetPack
    if (!pack || pack.id !== id || !Array.isArray(pack.parts) || !pack.rig) return null
    return pack
  } catch {
    return null
  }
}

async function listPets(): Promise<PetSummary[]> {
  const entries = await readdir(petsDir(), { withFileTypes: true })
  const summaries: PetSummary[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const pack = await readPet(entry.name)
    if (!pack) continue
    summaries.push({
      id: pack.id,
      name: pack.name,
      createdAt: pack.createdAt,
      fitScore: pack.rig.fitScore,
      abstractLevel: pack.rig.abstractLevel,
      partCount: pack.parts.length
    })
  }
  summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return summaries
}

async function getActivePet(): Promise<PetPack | null> {
  const settings = await readSettings()
  if (settings.activePetId) {
    const active = await readPet(settings.activePetId)
    if (active) return active
  }
  const summaries = await listPets()
  if (!summaries.length) return null
  const newest = await readPet(summaries[0].id)
  if (newest) await updateSettings({ activePetId: newest.id })
  return newest
}

function broadcastPet(pack: PetPack | null): void {
  petWindow?.webContents.send(IPC.petUpdated, pack)
}

function notifyStudioPetsChanged(): void {
  if (studioWindow && !studioWindow.isDestroyed()) studioWindow.webContents.send(IPC.petsChanged)
}

async function savePet(pack: PetPack): Promise<SavePetResult> {
  try {
    const id = safeId(pack.id)
    if (!pack.name || typeof pack.name !== 'string') throw new Error(mt('error.missingName'))
    if (!Array.isArray(pack.parts) || !pack.parts.length) throw new Error(mt('error.noParts'))
    if (
      (pack.sourceImageDataUrl && pack.sourceImageDataUrl.length > 30 * 1024 * 1024) ||
      (pack.mattedImageDataUrl && pack.mattedImageDataUrl.length > 30 * 1024 * 1024)
    ) {
      throw new Error(mt('error.sourceTooBig'))
    }
    const clean: PetPack = {
      ...pack,
      id,
      name: pack.name.trim().slice(0, 24) || (currentLanguage === 'en' ? 'Unnamed Pet' : '未命名宠物'),
      createdAt: pack.createdAt || new Date().toISOString()
    }
    const dir = path.join(petsDir(), id)
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, 'pet.json'), JSON.stringify(clean), 'utf8')
    const settings = await readSettings()
    if (!settings.activePetId || !(await readPet(settings.activePetId))) {
      await updateSettings({ activePetId: id })
    }
    return { ok: true, id }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

async function activatePet(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const pack = await readPet(safeId(id))
    if (!pack) return { ok: false, error: mt('error.petNotFound') }
    await updateSettings({ activePetId: pack.id })
    broadcastPet(pack)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

async function deletePet(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const safe = safeId(id)
    const dir = path.join(petsDir(), safe)
    if (!isInside(petsDir(), dir)) return { ok: false, error: mt('error.badPath') }
    await rm(dir, { recursive: true, force: true })
    const settings = await readSettings()
    if (settings.activePetId === safe) {
      const remaining = await listPets()
      const next = remaining.length ? remaining[0].id : null
      await updateSettings({ activePetId: next })
      broadcastPet(next ? await readPet(next) : null)
    }
    notifyStudioPetsChanged()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

async function importDroppedFile(filePath: string): Promise<ImportFileResult> {
  try {
    if (!filePath || !path.isAbsolute(filePath)) return { ok: false, error: mt('error.unreadablePath') }
    const info = await stat(filePath)
    if (!info.isFile()) return { ok: false, error: mt('error.onlyFiles') }
    if (info.size > 500 * 1024 * 1024) return { ok: false, error: mt('error.fileTooBig') }
    const day = new Date().toISOString().slice(0, 10)
    const destDir = path.join(inboxDir(), day)
    await mkdir(destDir, { recursive: true })
    const dest = await uniqueDestination(destDir, sanitizeFileName(path.basename(filePath)))
    // Copy, never move or delete the user's original file.
    await copyFile(filePath, dest)
    lastImport = { source: filePath, dest }
    return {
      ok: true,
      inboxPath: dest,
      fileName: path.basename(filePath),
      size: info.size
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

async function undoLastImport(): Promise<UndoResult> {
  if (!lastImport) return { ok: false, error: mt('error.nothingToUndo') }
  const { dest } = lastImport
  if (!isInside(inboxDir(), dest)) {
    lastImport = null
    return { ok: false, error: mt('error.unsafeUndo') }
  }
  try {
    await unlink(dest)
    lastImport = null
    return { ok: true, restored: path.basename(dest) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

function sendPetCommand(command: PetCommand): void {
  petWindow?.webContents.send(IPC.petCommand, command)
}

async function feedFileViaDialog(): Promise<void> {
  const options = {
    title: mt('dialog.feedTitle'),
    properties: ['openFile' as const]
  }
  const result =
    studioWindow && !studioWindow.isDestroyed()
      ? await dialog.showOpenDialog(studioWindow, options)
      : await dialog.showOpenDialog(options)
  if (result.canceled || !result.filePaths.length) return
  const imported = await importDroppedFile(result.filePaths[0])
  if (imported.ok) {
    sendPetCommand({
      type: 'toast',
      text: mt('toast.fed', { name: imported.fileName ?? (currentLanguage === 'en' ? 'file' : '文件') })
    })
    sendPetCommand({ type: 'react' })
  } else {
    sendPetCommand({
      type: 'toast',
      text: mt('toast.biteFail', {
        error: imported.error ?? (currentLanguage === 'en' ? 'unknown reason' : '未知原因')
      })
    })
  }
}

async function openInbox(): Promise<void> {
  await mkdir(inboxDir(), { recursive: true })
  await shell.openPath(inboxDir())
}

const OPACITY_LEVELS = [1, 0.85, 0.7, 0.5, 0.3]

const SIZE_LEVELS: Array<{ labelKey: MessageKey; value: number }> = [
  { labelKey: 'size.tiny', value: 0.7 },
  { labelKey: 'size.small', value: 0.85 },
  { labelKey: 'size.normal', value: 1 },
  { labelKey: 'size.large', value: 1.2 },
  { labelKey: 'size.huge', value: 1.45 }
]

async function undoFeedWithToast(): Promise<void> {
  const result = await undoLastImport()
  sendPetCommand({
    type: 'toast',
    text: result.ok
      ? mt('toast.undoDone', { name: result.restored ?? '' })
      : result.error ?? mt('toast.undoFail')
  })
}

function languageMenuTemplate(): MenuItemConstructorOptions {
  return {
    label: mt('menu.language'),
    submenu: LANGUAGES.map((lang) => ({
      label: mt(lang === 'zh' ? 'lang.zh' : 'lang.en'),
      type: 'radio' as const,
      checked: currentLanguage === lang,
      click: () => void updatePetSettings({ language: lang })
    }))
  }
}

function gamesMenuTemplate(): MenuItemConstructorOptions {
  const games: Array<{ key: MessageKey; game: PetGame }> = [
    { key: 'game.catch', game: 'catch' },
    { key: 'game.rps', game: 'rps' },
    { key: 'game.teaser', game: 'teaser' }
  ]
  return {
    label: mt('menu.games'),
    submenu: games.map(({ key, game }) => ({
      label: mt(key),
      click: () => sendPetCommand({ type: 'game', game })
    }))
  }
}

async function deleteActivePetWithConfirm(): Promise<void> {
  const stored = await readSettings()
  const activeId = stored.activePetId
  if (!activeId) return
  const pack = await readPet(activeId)
  if (!pack) return
  const remaining = (await listPets()).filter((pet) => pet.id !== activeId)
  const detail = [mt('dialog.deletePetDetail')]
  if (!remaining.length) detail.push(mt('dialog.deletePetLast'))
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    buttons: [mt('dialog.cancel'), mt('dialog.delete')],
    defaultId: 0,
    cancelId: 0,
    title: mt('dialog.deletePetTitle'),
    message: mt('dialog.deletePetMessage', { name: pack.name }),
    detail: detail.join('\n')
  }
  const win = petWindow && !petWindow.isDestroyed() ? petWindow : null
  const result = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
  if (result.response !== 1) return
  const res = await deletePet(activeId)
  if (!res.ok) {
    sendPetCommand({ type: 'toast', text: res.error ?? mt('toast.petDeleteFail') })
    return
  }
  sendPetCommand({ type: 'toast', text: mt('toast.petDeleted', { name: pack.name }) })
}

async function showPetMenu(): Promise<void> {
  const stored = await readSettings()
  const settings = stored.petSettings
  const activeId = stored.activePetId ?? null
  const changeSettings = async (patch: Partial<PetSettings>, toast?: string): Promise<void> => {
    await updatePetSettings(patch)
    if (toast) sendPetCommand({ type: 'toast', text: toast })
  }
  const trick = (key: MessageKey, animation: PetAnimation): MenuItemConstructorOptions => ({
    label: mt(key),
    click: () => sendPetCommand({ type: 'play', animation })
  })
  const template: MenuItemConstructorOptions[] = [
    { label: mt('menu.openStudio'), click: () => openStudio() },
    {
      label: mt('menu.tricks'),
      submenu: [
        trick('trick.wave', 'wave'),
        trick('trick.dance', 'dance'),
        trick('trick.jump', 'jump'),
        trick('trick.spin', 'spin'),
        trick('trick.stretch', 'stretch'),
        trick('trick.curious', 'curious'),
        trick('trick.sneeze', 'sneeze'),
        { type: 'separator' },
        {
          label: mt('trick.stealCursor'),
          click: () => sendPetCommand({ type: 'steal-cursor' })
        }
      ]
    },
    {
      label: mt('menu.settings'),
      submenu: [
        {
          label: mt('settings.behavior'),
          submenu: [
            {
              label: mt('settings.autoWander'),
              type: 'checkbox',
              checked: settings.autoWander,
              click: () => void changeSettings({ autoWander: !settings.autoWander })
            },
            {
              label: mt('settings.allowSleep'),
              type: 'checkbox',
              checked: settings.allowSleep,
              click: () => void changeSettings({ allowSleep: !settings.allowSleep })
            },
            {
              label: mt('settings.mischief'),
              type: 'checkbox',
              checked: settings.mischief,
              click: () => void changeSettings({ mischief: !settings.mischief })
            },
            { type: 'separator' },
            {
              label: mt('settings.energy'),
              submenu: (['calm', 'normal', 'playful'] as PetEnergy[]).map((energy) => ({
                label: mt(`energy.${energy}` as MessageKey),
                type: 'radio' as const,
                checked: settings.energy === energy,
                click: () => void changeSettings({ energy })
              }))
            }
          ]
        },
        {
          label: mt('settings.size'),
          submenu: SIZE_LEVELS.map((level) => ({
            label: mt(level.labelKey),
            type: 'radio' as const,
            checked: Math.abs(settings.size - level.value) < 0.03,
            click: () =>
              void changeSettings({ size: level.value }, mt('toast.size', { name: mt(level.labelKey) }))
          }))
        },
        {
          label: mt('settings.opacity'),
          submenu: OPACITY_LEVELS.map((level) => ({
            label: `${Math.round(level * 100)}%`,
            type: 'radio' as const,
            checked: Math.abs(settings.opacity - level) < 0.03,
            click: () =>
              void changeSettings(
                { opacity: level },
                mt('toast.opacity', { value: Math.round(level * 100) })
              )
          }))
        }
      ]
    },
    gamesMenuTemplate(),
    languageMenuTemplate(),
    { type: 'separator' },
    {
      label: mt('menu.feed'),
      click: () => void feedFileViaDialog()
    },
    {
      label: mt('menu.openInbox'),
      click: () => void openInbox()
    },
    {
      label: mt('menu.undoFeed'),
      click: () => void undoFeedWithToast()
    },
    { type: 'separator' },
    {
      label: mt('menu.tutorial'),
      click: () => openTutorial()
    },
    {
      label: mt('menu.resetHome'),
      click: () => sendPetCommand({ type: 'reset' })
    },
    {
      label: mt('menu.deletePet'),
      enabled: Boolean(activeId),
      click: () => void deleteActivePetWithConfirm()
    },
    { label: mt('menu.quit'), click: () => app.quit() }
  ]
  Menu.buildFromTemplate(template).popup({ window: petWindow ?? undefined })
}

function createPetWindow(): void {
  if (petWindow && !petWindow.isDestroyed()) return
  const { workArea } = screen.getPrimaryDisplay()
  petWindow = new BrowserWindow({
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    backgroundColor: '#00000000',
    show: false,
    title: 'PetStitch Pet',
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  })
  petWindow.setAlwaysOnTop(true, 'screen-saver')
  petWindow.setIgnoreMouseEvents(true, { forward: true })
  applyPetOpacity(petOpacity)
  if (process.platform === 'darwin') {
    petWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  }
  petWindow.once('ready-to-show', () => petWindow?.showInactive())
  petWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault()
      petWindow?.hide()
    }
  })
  petWindow.on('closed', () => {
    petWindow = null
  })
  loadPage(petWindow, 'pet.html')
}

function createStudioWindow(): void {
  if (studioWindow && !studioWindow.isDestroyed()) {
    if (studioWindow.isMinimized()) studioWindow.restore()
    studioWindow.show()
    studioWindow.focus()
    return
  }
  studioWindow = new BrowserWindow({
    width: 1180,
    height: 840,
    minWidth: 980,
    minHeight: 680,
    show: false,
    title: 'PetStitch Studio',
    backgroundColor: '#f6f4ef',
    icon: resourcePath('icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  studioWindow.once('ready-to-show', () => studioWindow?.show())
  studioWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault()
      studioWindow?.hide()
    }
  })
  studioWindow.on('closed', () => {
    studioWindow = null
  })
  loadPage(studioWindow, 'studio.html')
}

function openStudio(): void {
  createStudioWindow()
}

function buildTrayTemplate(): MenuItemConstructorOptions[] {
  return [
    { label: mt('menu.openStudio'), click: () => openStudio() },
    {
      label: mt('tray.showHide'),
      click: () => {
        if (!petWindow) createPetWindow()
        else if (petWindow.isVisible()) petWindow.hide()
        else petWindow.showInactive()
      }
    },
    {
      label: mt('menu.resetHome'),
      click: () => sendPetCommand({ type: 'reset' })
    },
    {
      label: mt('tray.toggleWander'),
      click: () => {
        void (async () => {
          const current = (await readSettings()).petSettings
          await updatePetSettings({ autoWander: !current.autoWander })
        })()
      }
    },
    { type: 'separator' },
    gamesMenuTemplate(),
    languageMenuTemplate(),
    { type: 'separator' },
    {
      label: mt('menu.feed'),
      click: () => void feedFileViaDialog()
    },
    {
      label: mt('menu.openInbox'),
      click: () => void openInbox()
    },
    {
      label: mt('menu.undoFeed'),
      click: () => void undoFeedWithToast()
    },
    { type: 'separator' },
    { label: mt('menu.tutorial'), click: () => openTutorial() },
    { label: mt('menu.deletePet'), click: () => void deleteActivePetWithConfirm() },
    { label: mt('menu.quit'), click: () => app.quit() }
  ]
}

function refreshTrayMenu(): void {
  if (!tray) return
  tray.setToolTip(mt('tray.tooltip'))
  tray.setContextMenu(Menu.buildFromTemplate(buildTrayTemplate()))
}

function createTray(): void {
  if (tray) return
  const iconPath =
    process.platform === 'darwin'
      ? resourcePath('trayTemplate.png')
      : resourcePath('icon.png')
  let icon = nativeImage.createFromPath(iconPath)
  if (icon.isEmpty()) icon = nativeImage.createEmpty()
  if (process.platform === 'darwin') icon.setTemplateImage(true)
  tray = new Tray(icon.resize({ width: process.platform === 'darwin' ? 18 : 20, height: process.platform === 'darwin' ? 18 : 20 }))
  tray.setToolTip(mt('tray.tooltip'))
  tray.setContextMenu(Menu.buildFromTemplate(buildTrayTemplate()))
  tray.on('double-click', () => openStudio())
}

function openTutorial(): void {
  openStudio()
  if (!studioWindow || studioWindow.isDestroyed()) return
  const win = studioWindow
  const send = (): void => {
    if (!win.isDestroyed()) win.webContents.send(IPC.studioTutorial)
  }
  if (win.webContents.isLoading() || !win.webContents.getURL()) {
    win.webContents.once('did-finish-load', send)
  } else {
    send()
  }
}

function dataUrlToBuffer(dataUrl: string): Buffer {
  const match = /^data:image\/(?:png|jpeg|jpg|webp);base64,(.+)$/i.exec(dataUrl)
  if (!match) throw new Error(mt('error.unsupportedImage'))
  return Buffer.from(match[1], 'base64')
}

function registerIpc(): void {
  ipcMain.handle(IPC.workArea, () => screen.getPrimaryDisplay().workArea)

  ipcMain.handle(IPC.capabilities, (): Capabilities => {
    return {
      backgroundRemoval: existsSync(modelPath()) && onnxAvailable() ? 'onnx' : 'heuristic',
      version: app.getVersion()
    }
  })

  ipcMain.on(IPC.petInteractive, (event, interactive: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (interactive === true) win.setIgnoreMouseEvents(false)
    else win.setIgnoreMouseEvents(true, { forward: true })
  })

  ipcMain.on(IPC.petOpenStudio, () => openStudio())
  ipcMain.on(IPC.petQuit, () => app.quit())
  ipcMain.on(IPC.petShowMenu, () => void showPetMenu())
  ipcMain.handle(IPC.petSettingsGet, async () => (await readSettings()).petSettings)
  ipcMain.handle(IPC.petSettingsUpdate, (_event, patch: Partial<PetSettings>) =>
    updatePetSettings(patch && typeof patch === 'object' ? patch : {})
  )

  ipcMain.handle(IPC.petsGetActive, () => getActivePet())
  ipcMain.handle(IPC.petsList, () => listPets())
  ipcMain.handle(IPC.petsSave, (_event, pack: PetPack) => savePet(pack))
  ipcMain.handle(IPC.petsActivate, (_event, id: string) => activatePet(id))
  ipcMain.handle(IPC.petsDelete, (_event, id: string) => deletePet(id))

  ipcMain.handle(IPC.filesImport, (_event, filePath: string) => importDroppedFile(filePath))
  ipcMain.handle(IPC.filesUndo, () => undoLastImport())

  ipcMain.handle(IPC.filesOpen, async (_event, target: string) => {
    if (!isInside(inboxDir(), target) && !isInside(petsDir(), target)) {
      return { ok: false, error: mt('error.openOnlyInbox') }
    }
    const error = await shell.openPath(target)
    return { ok: !error, error: error || undefined }
  })

  ipcMain.handle(IPC.filesShow, (_event, target: string) => {
    if (!isInside(inboxDir(), target) && !isInside(petsDir(), target)) {
      return { ok: false, error: mt('error.locateOnlyInbox') }
    }
    shell.showItemInFolder(target)
    return { ok: true }
  })

  ipcMain.handle(IPC.aiRemoveBackground, async (_event, dataUrl: string): Promise<RemoveBackgroundResult> => {
    try {
      if (typeof dataUrl !== 'string' || dataUrl.length > MAX_MODEL_INPUT_BYTES * 2) {
        return { ok: false, error: mt('error.imageTooBigMatting') }
      }
      if (!existsSync(modelPath())) return { ok: false, error: mt('error.modelMissing') }
      const input = dataUrlToBuffer(dataUrl)
      if (input.length > MAX_MODEL_INPUT_BYTES) return { ok: false, error: mt('error.imageTooBigMatting') }
      const output = await removeBackgroundBuffer(input, modelPath())
      return {
        ok: true,
        dataUrl: `data:image/png;base64,${output.toString('base64')}`,
        engine: 'onnx'
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => openStudio())

  app.whenReady().then(async () => {
    await ensureDirs()
    const initialSettings = await readSettings()
    petOpacity = initialSettings.petSettings.opacity
    currentLanguage = initialSettings.petSettings.language
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    registerIpc()
    createPetWindow()
    createTray()
    if (process.env.PETSTITCH_OPEN_STUDIO === '1') openStudio()

    app.on('activate', () => {
      if (!petWindow) createPetWindow()
      openStudio()
    })
  })

  app.on('before-quit', () => {
    isQuitting = true
  })

  app.on('window-all-closed', () => {
    // Keep running in the tray; the pet lives on.
  })

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event, url) => {
      const allowed = isDev && process.env.VITE_DEV_SERVER_URL && url.startsWith(process.env.VITE_DEV_SERVER_URL)
      if (!allowed && !url.startsWith('file://')) event.preventDefault()
    })
  })
}
