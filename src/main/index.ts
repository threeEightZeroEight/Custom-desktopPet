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
import { removeBackgroundBuffer } from './backgroundRemoval'
import { IPC } from '../shared/ipc'
import { DEFAULT_PET_SETTINGS, MAX_MODEL_INPUT_BYTES } from '../shared/constants'
import type {
  Capabilities,
  ImportFileResult,
  PetCommand,
  PetEnergy,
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

interface AppSettings {
  activePetId: string | null
  petSettings: PetSettings
}

const PET_ENERGIES: PetEnergy[] = ['calm', 'normal', 'playful']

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
    energy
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
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(id)) throw new Error('非法的宠物 ID')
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
  applyPetOpacity(next.opacity)
  sendPetCommand({ type: 'settings', settings: next })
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

async function savePet(pack: PetPack): Promise<SavePetResult> {
  try {
    const id = safeId(pack.id)
    if (!pack.name || typeof pack.name !== 'string') throw new Error('缺少宠物名字')
    if (!Array.isArray(pack.parts) || !pack.parts.length) throw new Error('没有可保存的部件')
    if (pack.sourceImageDataUrl && pack.sourceImageDataUrl.length > 30 * 1024 * 1024) {
      throw new Error('原图太大')
    }
    const clean: PetPack = {
      ...pack,
      id,
      name: pack.name.trim().slice(0, 24) || '未命名宠物',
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
    if (!pack) return { ok: false, error: '找不到这只宠物' }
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
    if (!isInside(petsDir(), dir)) return { ok: false, error: '非法路径' }
    await rm(dir, { recursive: true, force: true })
    const settings = await readSettings()
    if (settings.activePetId === safe) {
      const remaining = await listPets()
      const next = remaining.length ? remaining[0].id : null
      await updateSettings({ activePetId: next })
      broadcastPet(next ? await readPet(next) : null)
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

async function importDroppedFile(filePath: string): Promise<ImportFileResult> {
  try {
    if (!filePath || !path.isAbsolute(filePath)) return { ok: false, error: '无法读取文件路径' }
    const info = await stat(filePath)
    if (!info.isFile()) return { ok: false, error: '只能投喂文件，不能投喂文件夹' }
    if (info.size > 500 * 1024 * 1024) return { ok: false, error: '文件超过 500MB，宠物吃不下' }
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
  if (!lastImport) return { ok: false, error: '没有可撤销的投喂' }
  const { dest } = lastImport
  if (!isInside(inboxDir(), dest)) {
    lastImport = null
    return { ok: false, error: '撤销路径不安全' }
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
    title: '选择要投喂的文件',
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
      text: `叼走了「${imported.fileName ?? '文件'}」→ 宠物窝（右键可撤销）`
    })
    sendPetCommand({ type: 'react' })
  } else {
    sendPetCommand({ type: 'toast', text: `咬不动：${imported.error ?? '未知原因'}` })
  }
}

async function openInbox(): Promise<void> {
  await mkdir(inboxDir(), { recursive: true })
  await shell.openPath(inboxDir())
}

const OPACITY_LEVELS = [1, 0.85, 0.7, 0.5, 0.3]

const SIZE_LEVELS: Array<{ label: string; value: number }> = [
  { label: '迷你', value: 0.7 },
  { label: '小', value: 0.85 },
  { label: '正常', value: 1 },
  { label: '大', value: 1.2 },
  { label: '巨大', value: 1.45 }
]

async function showPetMenu(): Promise<void> {
  const settings = (await readSettings()).petSettings
  const changeSettings = async (patch: Partial<PetSettings>, toast?: string): Promise<void> => {
    await updatePetSettings(patch)
    if (toast) sendPetCommand({ type: 'toast', text: toast })
  }
  const template: MenuItemConstructorOptions[] = [
    { label: '打开工坊', click: () => openStudio() },
    {
      label: '让它表演',
      submenu: [
        { label: '挥手', click: () => sendPetCommand({ type: 'play', animation: 'wave' }) },
        { label: '跳舞', click: () => sendPetCommand({ type: 'play', animation: 'dance' }) },
        { label: '蹦一下', click: () => sendPetCommand({ type: 'play', animation: 'jump' }) },
        { label: '转圈', click: () => sendPetCommand({ type: 'play', animation: 'spin' }) },
        { label: '伸懒腰', click: () => sendPetCommand({ type: 'play', animation: 'stretch' }) },
        { label: '东张西望', click: () => sendPetCommand({ type: 'play', animation: 'curious' }) },
        { label: '打喷嚏', click: () => sendPetCommand({ type: 'play', animation: 'sneeze' }) }
      ]
    },
    {
      label: '宠物设置',
      submenu: [
        {
          label: '行为',
          submenu: [
            {
              label: '自动游荡',
              type: 'checkbox',
              checked: settings.autoWander,
              click: () => void changeSettings({ autoWander: !settings.autoWander })
            },
            {
              label: '允许打盹',
              type: 'checkbox',
              checked: settings.allowSleep,
              click: () => void changeSettings({ allowSleep: !settings.allowSleep })
            },
            { type: 'separator' },
            {
              label: '性格',
              submenu: [
                {
                  label: '安静',
                  type: 'radio',
                  checked: settings.energy === 'calm',
                  click: () => void changeSettings({ energy: 'calm' })
                },
                {
                  label: '正常',
                  type: 'radio',
                  checked: settings.energy === 'normal',
                  click: () => void changeSettings({ energy: 'normal' })
                },
                {
                  label: '活泼',
                  type: 'radio',
                  checked: settings.energy === 'playful',
                  click: () => void changeSettings({ energy: 'playful' })
                }
              ]
            }
          ]
        },
        {
          label: '大小',
          submenu: SIZE_LEVELS.map((level) => ({
            label: level.label,
            type: 'radio' as const,
            checked: Math.abs(settings.size - level.value) < 0.03,
            click: () => void changeSettings({ size: level.value }, `大小：${level.label}`)
          }))
        },
        {
          label: '透明度',
          submenu: OPACITY_LEVELS.map((level) => ({
            label: `${Math.round(level * 100)}%`,
            type: 'radio' as const,
            checked: Math.abs(settings.opacity - level) < 0.03,
            click: () => void changeSettings({ opacity: level }, `透明度：${Math.round(level * 100)}%`)
          }))
        }
      ]
    },
    {
      label: '小游戏',
      submenu: [
        { label: '接住文件（敬请期待）', enabled: false },
        { label: '猜拳（敬请期待）', enabled: false },
        { label: '逗宠棒（敬请期待）', enabled: false }
      ]
    },
    { type: 'separator' },
    {
      label: '投喂文件...',
      click: () => void feedFileViaDialog()
    },
    {
      label: '打开宠物窝',
      click: () => void openInbox()
    },
    {
      label: '撤销上一次投喂',
      click: async () => {
        const result = await undoLastImport()
        sendPetCommand({
          type: 'toast',
          text: result.ok ? `已撤销投喂：${result.restored ?? ''}` : result.error ?? '撤销失败'
        })
      }
    },
    { type: 'separator' },
    {
      label: '让它回家',
      click: () => sendPetCommand({ type: 'reset' })
    },
    { label: '退出 PetStitch', click: () => app.quit() }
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
  tray.setToolTip('PetStitch · 拼好宠')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开工坊', click: () => openStudio() },
      {
        label: '显示 / 隐藏桌宠',
        click: () => {
          if (!petWindow) createPetWindow()
          else if (petWindow.isVisible()) petWindow.hide()
          else petWindow.showInactive()
        }
      },
      {
        label: '让它回家',
        click: () => sendPetCommand({ type: 'reset' })
      },
      {
        label: '暂停 / 继续游荡',
        click: () => {
          void (async () => {
            const current = (await readSettings()).petSettings
            await updatePetSettings({ autoWander: !current.autoWander })
          })()
        }
      },
      { type: 'separator' },
      {
        label: '投喂文件...',
        click: () => void feedFileViaDialog()
      },
      {
        label: '打开宠物窝',
        click: () => void openInbox()
      },
      {
        label: '撤销上一次投喂',
        click: async () => {
          const result = await undoLastImport()
          sendPetCommand({
            type: 'toast',
            text: result.ok ? `已撤销投喂：${result.restored ?? ''}` : result.error ?? '撤销失败'
          })
        }
      },
      { type: 'separator' },
      { label: '退出 PetStitch', click: () => app.quit() }
    ])
  )
  tray.on('double-click', () => openStudio())
}

function dataUrlToBuffer(dataUrl: string): Buffer {
  const match = /^data:image\/(?:png|jpeg|jpg|webp);base64,(.+)$/i.exec(dataUrl)
  if (!match) throw new Error('不支持的图片格式')
  return Buffer.from(match[1], 'base64')
}

function registerIpc(): void {
  ipcMain.handle(IPC.workArea, () => screen.getPrimaryDisplay().workArea)

  ipcMain.handle(IPC.capabilities, (): Capabilities => {
    return {
      backgroundRemoval: existsSync(modelPath()) ? 'onnx' : 'heuristic',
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
      return { ok: false, error: '只能打开宠物窝或宠物目录中的文件' }
    }
    const error = await shell.openPath(target)
    return { ok: !error, error: error || undefined }
  })

  ipcMain.handle(IPC.filesShow, (_event, target: string) => {
    if (!isInside(inboxDir(), target) && !isInside(petsDir(), target)) {
      return { ok: false, error: '只能定位宠物窝或宠物目录中的文件' }
    }
    shell.showItemInFolder(target)
    return { ok: true }
  })

  ipcMain.handle(IPC.aiRemoveBackground, async (_event, dataUrl: string): Promise<RemoveBackgroundResult> => {
    try {
      if (typeof dataUrl !== 'string' || dataUrl.length > MAX_MODEL_INPUT_BYTES * 2) {
        return { ok: false, error: '图片太大，无法本地去背' }
      }
      if (!existsSync(modelPath())) return { ok: false, error: '本地去背模型不存在' }
      const input = dataUrlToBuffer(dataUrl)
      if (input.length > MAX_MODEL_INPUT_BYTES) return { ok: false, error: '图片太大，无法本地去背' }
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
