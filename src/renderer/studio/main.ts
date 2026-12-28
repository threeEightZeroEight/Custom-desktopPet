import type { Language, PartLabel, PetPack, PetPart, PetSummary, RigSlot } from '../../shared/types'
import { MAX_UPLOAD_BYTES } from '../../shared/constants'
import {
  boneLabel,
  localizeError,
  localizeNote,
  localizePetName,
  partDisplayName,
  partLabel,
  translate,
  type MessageKey
} from '../../shared/i18n'
import { buildPose } from '../shared/animation'
import {
  buildPetPackFromImage,
  computeSliceMapping,
  cropImageDataToDataUrl,
  defaultBoneForLabel,
  imageDataFromSource,
  mapSliceRectFromSource,
  randomizePack,
  type Rect,
  type SliceMapping
} from '../shared/imagePipeline'
import {
  distanceBetween,
  isUsablePolygon,
  MIN_SLICE_SIZE,
  polygonBounds,
  type Point
} from '../shared/sliceGeometry'
import {
  addPartFromSlice,
  alignBonesToParts,
  moveBoneWorld,
  moveSlot,
  normalizeSlotOrder,
  orderedSlots,
  relabelPart,
  removePart,
  renamePart,
  replacePartImage,
  repositionPart,
  resetSlotTransform,
  setSlotBone,
  slotLayerIndex,
  type SlotMove
} from '../shared/rigEditing'
import { computeBoneMatrices, drawRig, loadPartImages } from '../shared/rigRuntime'
import { clampStretch } from '../shared/rigSkin'

function el<T extends Element>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing element: ${id}`)
  return node as unknown as T
}

const engineBadge = el<HTMLSpanElement>('engine-badge')
const changeImageBtn = el<HTMLButtonElement>('change-image-btn')
const petCount = el<HTMLSpanElement>('pet-count')
const petList = el<HTMLDivElement>('pet-list')
const uploadCard = el<HTMLElement>('upload-card')
const fileInput = el<HTMLInputElement>('file-input')
const uploadEmpty = el<HTMLDivElement>('upload-empty')
const chooseBtn = el<HTMLButtonElement>('choose-btn')
const working = el<HTMLDivElement>('working')
const workingTitle = el<HTMLDivElement>('working-title')
const workbench = el<HTMLElement>('workbench')
const previewArea = el<HTMLDivElement>('preview-area')
const previewPanel = el<HTMLElement>('preview-panel')
const previewClosed = el<HTMLElement>('preview-closed')
const previewStage = el<HTMLDivElement>('preview-stage')
const sourceWindow = el<HTMLElement>('source-window')
const sourceHead = el<HTMLDivElement>('source-head')
const viewMenuWrap = el<HTMLDivElement>('view-menu-wrap')
const viewMenuBtn = el<HTMLButtonElement>('view-menu-btn')
const viewMenu = el<HTMLDivElement>('view-menu')
const reopenPreviewBtn = el<HTMLButtonElement>('reopen-preview-btn')
const sourcePreview = el<HTMLImageElement>('source-preview')
const partsPanel = el<HTMLElement>('parts-panel')
const reportPanel = el<HTMLElement>('report-panel')
const partsGrid = el<HTMLDivElement>('parts-grid')
const partCount = el<HTMLSpanElement>('part-count')
const sliceAddBtn = el<HTMLButtonElement>('slice-add-btn')
const partEditor = el<HTMLDivElement>('part-editor')
const partEditorThumb = el<HTMLImageElement>('part-editor-thumb')
const partEditorKicker = el<HTMLSpanElement>('part-editor-kicker')
const partEditorName = el<HTMLInputElement>('part-editor-name')
const partEditorClose = el<HTMLButtonElement>('part-editor-close')
const partBone = el<HTMLSelectElement>('part-bone')
const partOffsetX = el<HTMLInputElement>('part-offset-x')
const partOffsetXValue = el<HTMLSpanElement>('part-offset-x-value')
const partOffsetY = el<HTMLInputElement>('part-offset-y')
const partOffsetYValue = el<HTMLSpanElement>('part-offset-y-value')
const partRotation = el<HTMLInputElement>('part-rotation')
const partRotationValue = el<HTMLSpanElement>('part-rotation-value')
const partScale = el<HTMLInputElement>('part-scale')
const partScaleValue = el<HTMLSpanElement>('part-scale-value')
const partFlipX = el<HTMLButtonElement>('part-flip-x')
const partFlipY = el<HTMLButtonElement>('part-flip-y')
const partLayerLabel = el<HTMLSpanElement>('part-layer-label')
const partResetBtn = el<HTMLButtonElement>('part-reset-btn')
const partSliceBtn = el<HTMLButtonElement>('part-slice-btn')
const partDeleteBtn = el<HTMLButtonElement>('part-delete-btn')
const sliceDialog = el<HTMLDivElement>('slice-dialog')
const sliceTitle = el<HTMLHeadingElement>('slice-title')
const sliceClose = el<HTMLButtonElement>('slice-close')
const sliceTools = el<HTMLDivElement>('slice-tools')
const sliceSourceToggle = el<HTMLDivElement>('slice-source-toggle')
const sliceHint = el<HTMLSpanElement>('slice-hint')
const sliceReadout = el<HTMLSpanElement>('slice-readout')
const sliceLoading = el<HTMLDivElement>('slice-loading')
const sliceWrap = el<HTMLDivElement>('slice-wrap')
const sliceCanvas = el<HTMLCanvasElement>('slice-canvas')
const sliceBox = el<HTMLDivElement>('slice-box')
const sliceShape = el<SVGSVGElement>('slice-shape')
const sliceShade = el<SVGPathElement>('slice-shade')
const slicePoly = el<SVGPolygonElement>('slice-poly')
const slicePolyLine = el<SVGPolylineElement>('slice-poly-line')
const sliceCloseHint = el<SVGLineElement>('slice-close-hint')
const sliceVertices = el<SVGGElement>('slice-vertices')
const sliceLabelField = el<HTMLDivElement>('slice-label-field')
const sliceLabel = el<HTMLSelectElement>('slice-label')
const sliceBoneField = el<HTMLDivElement>('slice-bone-field')
const sliceBone = el<HTMLSelectElement>('slice-bone')
const sliceFaceNote = el<HTMLSpanElement>('slice-face-note')
const sliceReplaceNote = el<HTMLSpanElement>('slice-replace-note')
const sliceCancel = el<HTMLButtonElement>('slice-cancel')
const sliceConfirm = el<HTMLButtonElement>('slice-confirm')
const previewCanvas = el<HTMLCanvasElement>('preview-canvas')
const previewState = el<HTMLSpanElement>('preview-state')
const previewNote = el<HTMLSpanElement>('preview-note')
const previewZoomOut = el<HTMLButtonElement>('preview-zoom-out')
const previewZoomReset = el<HTMLButtonElement>('preview-zoom-reset')
const previewZoomIn = el<HTMLButtonElement>('preview-zoom-in')
const previewZoomValue = el<HTMLSpanElement>('preview-zoom-value')
const boneToggleBtn = el<HTMLButtonElement>('bone-toggle-btn')
const boneAlignBtn = el<HTMLButtonElement>('bone-align-btn')
const sliceStage = el<HTMLDivElement>('slice-stage')
const sliceZoomOut = el<HTMLButtonElement>('slice-zoom-out')
const sliceZoomReset = el<HTMLButtonElement>('slice-zoom-reset')
const sliceZoomIn = el<HTMLButtonElement>('slice-zoom-in')
const sliceZoomValue = el<HTMLSpanElement>('slice-zoom-value')
const fitBadge = el<HTMLSpanElement>('fit-badge')
const fitScore = el<HTMLSpanElement>('fit-score')
const fitBarFill = el<HTMLDivElement>('fit-bar-fill')
const notesList = el<HTMLUListElement>('notes-list')
const abstractSlider = el<HTMLInputElement>('abstract-slider')
const abstractValue = el<HTMLSpanElement>('abstract-value')
const stretchSlider = el<HTMLInputElement>('stretch-slider')
const stretchValue = el<HTMLSpanElement>('stretch-value')
const petName = el<HTMLInputElement>('pet-name')
const randomBtn = el<HTMLButtonElement>('random-btn')
const saveBtn = el<HTMLButtonElement>('save-btn')
const toast = el<HTMLDivElement>('toast')
const tutorialBtn = el<HTMLButtonElement>('tutorial-btn')
const langBtn = el<HTMLButtonElement>('lang-btn')
const tutorialOverlay = el<HTMLDivElement>('tutorial')
const tutorialClose = el<HTMLButtonElement>('tutorial-close')
const layoutEl = el<HTMLDivElement>('layout')
const sidebarEl = el<HTMLElement>('sidebar')
const resizeSidebar = el<HTMLDivElement>('resize-sidebar')
const resizeReport = el<HTMLDivElement>('resize-report')
const resizeParts = el<HTMLDivElement>('resize-parts')
const sourceResize = el<HTMLDivElement>('source-resize')

type PanelId = 'preview' | 'source' | 'parts' | 'report'

const panelState: Record<PanelId, boolean> = {
  preview: true,
  source: true,
  parts: true,
  report: true
}

let currentPack: PetPack | null = null
let currentImages = new Map<string, HTMLImageElement>()
let savedPets: PetSummary[] = []
let activeId: string | null = null
let selectedPartId: string | null = null
let previewStart = performance.now()
let previewRaf = 0
const JOINT_BONES = ['torso', 'head', 'armL', 'armR', 'legL', 'legR'] as const
let boneEditMode = false
let boneDragId: string | null = null
let boneHoverId: string | null = null
let previewView = { scale: 1, originX: 0, originY: 0 }
let previewBaseScale = 1
let previewSize = { w: 1, h: 1 }
let previewZoom = 1
let previewPan = { x: 0, y: 0 }
let previewPanDrag: {
  pointerId: number
  startX: number
  startY: number
  panX: number
  panY: number
} | null = null
const PREVIEW_ZOOM_MIN = 0.5
const PREVIEW_ZOOM_MAX = 4
const PREVIEW_ZOOM_STOPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4]
let toastTimer: number | undefined
let lang: Language = 'zh'
let engineMode: 'onnx' | 'heuristic' | 'fallback' = 'fallback'
let workingKey: MessageKey = 'studio.workingSplit'

type SliceSourceKey = 'matted' | 'source'
type SliceTool = 'rect' | 'pen' | 'lasso'

interface SliceSource {
  key: SliceSourceKey
  dataUrl: string
}

interface SliceSession {
  mode: 'add' | 'replace'
  targetPartId: string | null
  sources: SliceSource[]
  activeKey: SliceSourceKey
  imageData: ImageData | null
  /** Mapping of the pet's cutout image used when the rig was built. */
  mapping: SliceMapping | null
  /** Pixel size of the pet's cutout image that `mapping` belongs to. */
  cutoutSize: { width: number; height: number } | null
  scale: number
  zoom: number
  pan: { x: number; y: number }
  baseW: number
  baseH: number
  token: number
  tool: SliceTool
  rect: Rect | null
  rectDrag: { startX: number; startY: number } | null
  penPoints: Point[]
  penHover: Point | null
  penClosed: boolean
  penDragVertex: number | null
  lassoPoints: Point[]
  lassoClosed: boolean
  lassoDragging: boolean
}

let sliceSession: SliceSession | null = null
let preferredSliceTool: SliceTool = 'rect'
const SLICE_ZOOM_MIN = 0.5
const SLICE_ZOOM_MAX = 8
const SLICE_ZOOM_STOPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 6, 8]
let sliceSpaceHeld = false
let slicePanDrag: {
  pointerId: number
  startX: number
  startY: number
  panX: number
  panY: number
} | null = null

interface LayoutPrefs {
  sidebarW?: number
  reportW?: number
  partsH?: number
  sourceW?: number
  sourceH?: number
}

type ResizeKind = 'sidebar' | 'report' | 'parts'

interface ResizeDrag {
  kind: ResizeKind
  pointerId: number
  startX: number
  startY: number
  startSize: number
}

const LAYOUT_STORAGE_KEY = 'petstitch.studio.layout.v1'

let layoutPrefs: LayoutPrefs = loadLayoutPrefs()
let resizeState: ResizeDrag | null = null
let sourceResizeState: {
  pointerId: number
  startX: number
  startY: number
  startW: number
  startH: number
} | null = null

function tr(key: MessageKey, vars?: Record<string, string | number>): string {
  return translate(lang, key, vars)
}

function showToast(text: string): void {
  toast.textContent = text
  toast.classList.remove('hidden')
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toast.classList.add('hidden'), 2800)
}

function setWorkingKey(key: MessageKey): void {
  workingKey = key
  workingTitle.textContent = tr(key)
}

/* ---------- 面板尺寸记忆与缩放 ---------- */

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function loadLayoutPrefs(): LayoutPrefs {
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const prefs: LayoutPrefs = {}
    for (const key of ['sidebarW', 'reportW', 'partsH', 'sourceW', 'sourceH'] as const) {
      const value = parsed?.[key]
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) prefs[key] = value
    }
    return prefs
  } catch {
    return {}
  }
}

function saveLayoutPrefs(): void {
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layoutPrefs))
  } catch {
    // Storage may be unavailable; the layout still works for this session.
  }
}

function applyLayoutVars(): void {
  if (layoutPrefs.sidebarW !== undefined) {
    layoutEl.style.setProperty('--sidebar-w', `${layoutPrefs.sidebarW}px`)
  } else {
    layoutEl.style.removeProperty('--sidebar-w')
  }
  if (layoutPrefs.reportW !== undefined) {
    workbench.style.setProperty('--report-w', `${layoutPrefs.reportW}px`)
  } else {
    workbench.style.removeProperty('--report-w')
  }
  if (layoutPrefs.partsH !== undefined) {
    const editing = workbench.classList.contains('part-editing')
    const height = editing ? Math.max(layoutPrefs.partsH, 332) : layoutPrefs.partsH
    workbench.style.setProperty('--parts-h', `${height}px`)
  } else {
    workbench.style.removeProperty('--parts-h')
  }
  if (layoutPrefs.sourceW !== undefined) {
    sourceWindow.style.width = `${layoutPrefs.sourceW}px`
  } else {
    sourceWindow.style.width = ''
  }
  const sourceBox = sourcePreview.parentElement
  if (sourceBox) {
    if (layoutPrefs.sourceH !== undefined) sourceBox.style.height = `${layoutPrefs.sourceH}px`
    else sourceBox.style.height = ''
  }
}

function clampLayoutPrefs(): void {
  if (layoutPrefs.sidebarW !== undefined) {
    layoutPrefs.sidebarW = Math.round(
      clamp(layoutPrefs.sidebarW, 168, Math.min(380, window.innerWidth * 0.4))
    )
  }
  if (!workbench.classList.contains('hidden') && workbench.clientWidth > 0) {
    if (layoutPrefs.reportW !== undefined) {
      const maxReport = Math.min(540, Math.max(236, workbench.clientWidth - 340))
      layoutPrefs.reportW = Math.round(clamp(layoutPrefs.reportW, 236, maxReport))
    }
    if (layoutPrefs.partsH !== undefined) {
      const editing = workbench.classList.contains('part-editing')
      const minParts = editing ? 332 : 140
      const maxParts = Math.max(minParts, Math.min(640, workbench.clientHeight - 230))
      layoutPrefs.partsH = Math.round(clamp(layoutPrefs.partsH, minParts, maxParts))
    }
  }
  if (layoutPrefs.sourceW !== undefined) {
    layoutPrefs.sourceW = Math.round(clamp(layoutPrefs.sourceW, 150, 460))
  }
  if (layoutPrefs.sourceH !== undefined) {
    layoutPrefs.sourceH = Math.round(clamp(layoutPrefs.sourceH, 90, 420))
  }
  applyLayoutVars()
}

const resizeHandles: Record<ResizeKind, HTMLDivElement> = {
  sidebar: resizeSidebar,
  report: resizeReport,
  parts: resizeParts
}

function resizeBounds(kind: ResizeKind): { min: number; max: number } {
  if (kind === 'sidebar') {
    return { min: 168, max: Math.min(380, window.innerWidth * 0.4) }
  }
  if (kind === 'report') {
    return { min: 236, max: Math.min(540, Math.max(236, workbench.clientWidth - 340)) }
  }
  const editing = workbench.classList.contains('part-editing')
  const min = editing ? 332 : 140
  return { min, max: Math.max(min, Math.min(640, workbench.clientHeight - 230)) }
}

function currentResizeSize(kind: ResizeKind): number {
  if (kind === 'sidebar') return sidebarEl.getBoundingClientRect().width
  if (kind === 'report') return reportPanel.getBoundingClientRect().width
  return partsPanel.getBoundingClientRect().height
}

function setResizePref(kind: ResizeKind, value: number): void {
  const bounds = resizeBounds(kind)
  const next = Math.round(clamp(value, bounds.min, bounds.max))
  if (kind === 'sidebar') layoutPrefs.sidebarW = next
  else if (kind === 'report') layoutPrefs.reportW = next
  else layoutPrefs.partsH = next
  applyLayoutVars()
}

function clearResizePref(kind: ResizeKind): void {
  if (kind === 'sidebar') delete layoutPrefs.sidebarW
  else if (kind === 'report') delete layoutPrefs.reportW
  else delete layoutPrefs.partsH
  applyLayoutVars()
  saveLayoutPrefs()
}

function beginResize(kind: ResizeKind, event: PointerEvent): void {
  if (event.button !== 0) return
  event.preventDefault()
  const handle = resizeHandles[kind]
  resizeState = {
    kind,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startSize: currentResizeSize(kind)
  }
  handle.classList.add('dragging')
  try {
    handle.setPointerCapture(event.pointerId)
  } catch {
    // Window-level listeners still track the drag if capture is unavailable.
  }
  document.body.classList.add(kind === 'parts' ? 'is-resizing-row' : 'is-resizing-col')
}

function updateResize(event: PointerEvent): void {
  if (!resizeState || event.pointerId !== resizeState.pointerId) return
  const { kind, startX, startY, startSize } = resizeState
  if (kind === 'sidebar') {
    setResizePref('sidebar', startSize + (event.clientX - startX))
  } else if (kind === 'report') {
    setResizePref('report', startSize - (event.clientX - startX))
  } else {
    setResizePref('parts', startSize - (event.clientY - startY))
    clampSourceWindow()
  }
}

function endResize(event: PointerEvent): void {
  if (!resizeState || event.pointerId !== resizeState.pointerId) return
  const handle = resizeHandles[resizeState.kind]
  handle.classList.remove('dragging')
  try {
    handle.releasePointerCapture(event.pointerId)
  } catch {
    // Ignore if capture was already released.
  }
  resizeState = null
  document.body.classList.remove('is-resizing-col', 'is-resizing-row')
  saveLayoutPrefs()
}

function nudgeResize(kind: ResizeKind, delta: number): void {
  setResizePref(kind, currentResizeSize(kind) + delta)
  saveLayoutPrefs()
}

for (const kind of Object.keys(resizeHandles) as ResizeKind[]) {
  const handle = resizeHandles[kind]
  handle.addEventListener('pointerdown', (event) => beginResize(kind, event))
  handle.addEventListener('dblclick', () => clearResizePref(kind))
  handle.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 40 : 16
    let delta = 0
    if (kind === 'parts') {
      if (event.key === 'ArrowUp') delta = step
      else if (event.key === 'ArrowDown') delta = -step
    } else if (kind === 'sidebar') {
      if (event.key === 'ArrowLeft') delta = -step
      else if (event.key === 'ArrowRight') delta = step
    } else {
      if (event.key === 'ArrowLeft') delta = step
      else if (event.key === 'ArrowRight') delta = -step
    }
    if (!delta) return
    event.preventDefault()
    nudgeResize(kind, delta)
  })
}

window.addEventListener('pointermove', updateResize)
window.addEventListener('pointerup', endResize)
window.addEventListener('pointercancel', endResize)

sourceResize.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  const box = sourcePreview.parentElement
  if (!box) return
  sourceResizeState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startW: sourceWindow.offsetWidth,
    startH: box.offsetHeight
  }
  sourceResize.classList.add('dragging')
  try {
    sourceResize.setPointerCapture(event.pointerId)
  } catch {
    // Window-level listeners still track the drag if capture is unavailable.
  }
  document.body.classList.add('is-resizing-source')
})

window.addEventListener('pointermove', (event) => {
  if (!sourceResizeState || event.pointerId !== sourceResizeState.pointerId) return
  const area = previewArea.getBoundingClientRect()
  const rect = sourceWindow.getBoundingClientRect()
  const maxW = Math.max(150, Math.min(460, area.width - (rect.left - area.left) - 6))
  const maxH = Math.max(90, Math.min(420, area.height - (rect.top - area.top) - 44))
  layoutPrefs.sourceW = Math.round(
    clamp(sourceResizeState.startW + (event.clientX - sourceResizeState.startX), 150, maxW)
  )
  layoutPrefs.sourceH = Math.round(
    clamp(sourceResizeState.startH + (event.clientY - sourceResizeState.startY), 90, maxH)
  )
  applyLayoutVars()
})

function endSourceResize(event: PointerEvent): void {
  if (!sourceResizeState || event.pointerId !== sourceResizeState.pointerId) return
  sourceResizeState = null
  sourceResize.classList.remove('dragging')
  document.body.classList.remove('is-resizing-source')
  try {
    sourceResize.releasePointerCapture(event.pointerId)
  } catch {
    // Ignore if capture was already released.
  }
  saveLayoutPrefs()
  clampSourceWindow()
}

window.addEventListener('pointerup', endSourceResize)
window.addEventListener('pointercancel', endSourceResize)
sourceResize.addEventListener('dblclick', (event) => {
  event.stopPropagation()
  delete layoutPrefs.sourceW
  delete layoutPrefs.sourceH
  applyLayoutVars()
  saveLayoutPrefs()
  clampSourceWindow()
})

window.addEventListener('blur', () => {
  if (resizeState) endResize(new PointerEvent('pointercancel', { pointerId: resizeState.pointerId }))
  if (sourceResizeState) {
    endSourceResize(new PointerEvent('pointercancel', { pointerId: sourceResizeState.pointerId }))
  }
})

window.addEventListener('resize', () => {
  clampLayoutPrefs()
  clampSourceWindow()
})

function refreshEngineBadge(): void {
  engineBadge.textContent =
    engineMode === 'onnx'
      ? tr('studio.engineOnnx')
      : engineMode === 'heuristic'
        ? tr('studio.engineHeuristic')
        : tr('studio.engineFallback')
}

function applyStaticI18n(): void {
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    node.textContent = tr(node.dataset.i18n as MessageKey)
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n-html]')) {
    node.innerHTML = tr(node.dataset.i18nHtml as MessageKey)
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    node.title = tr(node.dataset.i18nTitle as MessageKey)
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
    node.setAttribute('aria-label', tr(node.dataset.i18nAria as MessageKey))
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n-alt]')) {
    node.setAttribute('alt', tr(node.dataset.i18nAlt as MessageKey))
  }
  for (const node of document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) {
    node.placeholder = tr(node.dataset.i18nPlaceholder as MessageKey)
  }
}

function applyLanguage(next: Language): void {
  lang = next
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  langBtn.textContent = next === 'zh' ? 'EN' : '中文'
  applyStaticI18n()
  refreshEngineBadge()
  workingTitle.textContent = tr(workingKey)
  updateReport()
  renderParts()
  renderPetList()
  if (sliceSession) refreshSliceDialogTexts()
}

function setViewMenuOpen(open: boolean): void {
  viewMenu.classList.toggle('hidden', !open)
  viewMenuBtn.setAttribute('aria-expanded', String(open))
}

function setPanelOpen(id: PanelId, open: boolean): void {
  panelState[id] = open
  if (id === 'preview') {
    previewPanel.classList.toggle('hidden', !open)
    previewClosed.classList.toggle('hidden', open)
  } else if (id === 'source') {
    sourceWindow.classList.toggle('hidden', !open)
  } else if (id === 'parts') {
    partsPanel.classList.toggle('hidden', !open)
  } else {
    reportPanel.classList.toggle('hidden', !open)
  }

  workbench.classList.toggle('no-report', !panelState.report)
  workbench.classList.toggle('no-parts', !panelState.parts)

  for (const item of viewMenu.querySelectorAll<HTMLButtonElement>('.menu-item')) {
    item.setAttribute('aria-checked', String(panelState[item.dataset.panel as PanelId]))
  }

  if (id === 'preview' && open) {
    previewStart = performance.now()
    startPreviewLoop()
  }
}

function showUploadState(): void {
  if (boneEditMode) setBoneEditMode(false)
  currentPack = null
  currentImages.clear()
  activeId = null
  closeSliceDialog()
  clearPartSelection()
  setViewMenuOpen(false)
  uploadCard.classList.remove('hidden')
  workbench.classList.add('hidden')
  changeImageBtn.classList.add('hidden')
  viewMenuWrap.classList.add('hidden')
  uploadEmpty.classList.remove('hidden')
  working.classList.add('hidden')
}

function scoreClass(score: number): 'low' | 'mid' | 'high' {
  if (score >= 80) return 'high'
  if (score >= 55) return 'mid'
  return 'low'
}

function updateReport(): void {
  if (!currentPack) return
  const score = Math.max(0, Math.min(100, Math.round(currentPack.rig.fitScore)))
  const level = scoreClass(score)
  fitScore.textContent = String(score)
  fitBarFill.style.width = `${score}%`
  fitBarFill.className = `fit-bar-fill ${level === 'high' ? '' : level}`
  fitBadge.className = `fit-badge ${level === 'high' ? '' : level}`
  fitBadge.textContent =
    level === 'high' ? tr('studio.fitGood') : level === 'mid' ? tr('studio.fitMid') : tr('studio.fitLow')

  notesList.innerHTML = ''
  for (const note of currentPack.rig.notes.slice(0, 6)) {
    const item = document.createElement('li')
    item.textContent = localizeNote(note, lang)
    notesList.appendChild(item)
  }

  const abstract = Math.max(0, Math.min(100, Math.round(currentPack.rig.abstractLevel)))
  abstractSlider.value = String(abstract)
  abstractValue.textContent = `${abstract}%`
  const stretch = Math.round(clampStretch(currentPack.rig.stretch))
  stretchSlider.value = String(stretch)
  stretchValue.textContent = `${stretch}%`
  syncPreviewMeta()
}

function renderParts(): void {
  if (!currentPack) return
  const pack = currentPack
  const scrollLeft = partsGrid.scrollLeft
  partsGrid.innerHTML = ''
  partCount.textContent = tr('studio.partCount', { n: pack.parts.length })

  const orderedParts: PetPart[] = []
  for (const slot of orderedSlots(pack.rig)) {
    const part = pack.parts.find((item) => item.id === slot.partId)
    if (part && !orderedParts.includes(part)) orderedParts.push(part)
  }
  for (const part of pack.parts) {
    if (!orderedParts.includes(part)) orderedParts.push(part)
  }

  orderedParts.forEach((part, index) => {
    const card = document.createElement('div')
    card.className = `part-card${part.id === selectedPartId ? ' selected' : ''}`
    card.dataset.partId = part.id
    card.role = 'button'
    card.tabIndex = 0
    card.title = tr('studio.editPartHint')

    const layer = document.createElement('span')
    layer.className = 'part-layer'
    layer.textContent = `L${index + 1}`

    const imageWrap = document.createElement('div')
    imageWrap.className = 'part-image'
    const image = document.createElement('img')
    image.src = part.dataUrl
    image.alt = partDisplayName(part, lang)
    image.draggable = false
    imageWrap.appendChild(image)

    const label = document.createElement('div')
    label.className = 'part-label'
    label.textContent = partDisplayName(part, lang)

    const sub = document.createElement('div')
    sub.className = 'part-sub'
    sub.textContent = `${Math.round(part.width)} × ${Math.round(part.height)}`

    card.append(layer, imageWrap, label, sub)
    const activate = () => selectPart(part.id)
    card.addEventListener('click', activate)
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        activate()
      }
    })
    partsGrid.appendChild(card)
  })

  partsGrid.scrollLeft = scrollLeft
  if (selectedPartId) {
    const selectedCard = partsGrid.querySelector<HTMLElement>(
      `[data-part-id="${selectedPartId}"]`
    )
    if (selectedCard) {
      const cardRect = selectedCard.getBoundingClientRect()
      const gridRect = partsGrid.getBoundingClientRect()
      if (cardRect.left < gridRect.left || cardRect.right > gridRect.right) {
        partsGrid.scrollLeft +=
          cardRect.left - gridRect.left - (gridRect.width - cardRect.width) / 2
      }
    }
  }
  syncEditor()
}

function partById(partId: string): PetPart | undefined {
  return currentPack?.parts.find((part) => part.id === partId)
}

function slotForPart(partId: string): RigSlot | undefined {
  return currentPack?.rig.slots.find((slot) => slot.partId === partId)
}

function clearPartSelection(): void {
  selectedPartId = null
  workbench.classList.remove('part-editing')
  partEditor.classList.add('hidden')
  applyLayoutVars()
}

function selectPart(partId: string): void {
  if (!currentPack) return
  if (!currentPack.parts.some((part) => part.id === partId)) return
  selectedPartId = partId
  workbench.classList.add('part-editing')
  partEditor.classList.remove('hidden')
  applyLayoutVars()
  renderParts()
}

function deselectPart(): void {
  clearPartSelection()
  renderParts()
}

function setFlipState(button: HTMLButtonElement, on: boolean): void {
  button.classList.toggle('active', on)
  button.setAttribute('aria-pressed', String(on))
}

function rebuildBoneOptions(select: HTMLSelectElement, value: string): void {
  if (!currentPack) return
  select.innerHTML = ''
  for (const bone of currentPack.rig.bones) {
    const option = document.createElement('option')
    option.value = bone.id
    option.textContent = boneLabel(bone.id, lang)
    select.appendChild(option)
  }
  if (currentPack.rig.bones.some((bone) => bone.id === value)) select.value = value
  else select.value = currentPack.rig.bones[0]?.id ?? ''
}

function rebuildLabelOptions(select: HTMLSelectElement, value: string): void {
  select.innerHTML = ''
  const groups: { key: MessageKey; labels: PartLabel[] }[] = [
    { key: 'studio.labelGroupBody', labels: ['head', 'torso', 'armL', 'armR', 'legL', 'legR'] },
    { key: 'studio.labelGroupFace', labels: ['eyeL', 'eyeR', 'mouth'] },
    { key: 'studio.labelGroupOther', labels: ['accessory'] }
  ]
  for (const group of groups) {
    const optgroup = document.createElement('optgroup')
    optgroup.label = tr(group.key)
    for (const label of group.labels) {
      const option = document.createElement('option')
      option.value = label
      option.textContent = partLabel(label, lang)
      optgroup.appendChild(option)
    }
    select.appendChild(optgroup)
  }
  select.value = value
}

function syncEditor(): void {
  const pack = currentPack
  if (!pack || !selectedPartId) return
  const part = partById(selectedPartId)
  const slot = slotForPart(selectedPartId)
  if (!part || !slot) {
    deselectPart()
    return
  }
  const displayName = partDisplayName(part, lang)
  partEditorThumb.src = part.dataUrl
  partEditorThumb.alt = displayName
  partEditorKicker.textContent = tr('studio.editingPart', { name: partLabel(part.label, lang) })
  partEditorName.placeholder = partLabel(part.label, lang)
  if (document.activeElement !== partEditorName) partEditorName.value = part.name ?? ''

  rebuildBoneOptions(partBone, slot.bone)
  partOffsetX.value = String(Math.round(slot.x))
  partOffsetXValue.textContent = String(Math.round(slot.x))
  partOffsetY.value = String(Math.round(slot.y))
  partOffsetYValue.textContent = String(Math.round(slot.y))
  const degrees = Math.round(((slot.rotation ?? 0) * 180) / Math.PI)
  partRotation.value = String(degrees)
  partRotationValue.textContent = `${degrees}°`
  const scalePercent = Math.round((slot.scaleX ?? 1) * 100)
  partScale.value = String(scalePercent)
  partScaleValue.textContent = `${scalePercent}%`
  setFlipState(partFlipX, Boolean(slot.flipX))
  setFlipState(partFlipY, Boolean(slot.flipY))
  partLayerLabel.textContent = tr('studio.layerBadge', {
    n: slotLayerIndex(pack.rig, slot.id),
    total: pack.rig.slots.length
  })
}

async function refreshPartImages(): Promise<void> {
  if (!currentPack) return
  currentImages = await loadPartImages(currentPack)
}

/* ---------- 部位编辑交互 ---------- */

partEditorClose.addEventListener('click', () => deselectPart())

partEditorName.addEventListener('input', () => {
  if (!currentPack || !selectedPartId) return
  renamePart(currentPack, selectedPartId, partEditorName.value)
  const part = partById(selectedPartId)
  if (!part) return
  const labelNode = partsGrid.querySelector<HTMLElement>(
    `[data-part-id="${selectedPartId}"] .part-label`
  )
  if (labelNode) labelNode.textContent = partDisplayName(part, lang)
})

partBone.addEventListener('change', () => {
  if (!currentPack || !selectedPartId) return
  const slot = slotForPart(selectedPartId)
  if (!slot) return
  setSlotBone(currentPack.rig, slot.id, partBone.value)
  syncEditor()
})

partOffsetX.addEventListener('input', () => {
  const slot = selectedPartId ? slotForPart(selectedPartId) : undefined
  if (!slot) return
  slot.x = Number(partOffsetX.value)
  partOffsetXValue.textContent = String(Math.round(slot.x))
})

partOffsetY.addEventListener('input', () => {
  const slot = selectedPartId ? slotForPart(selectedPartId) : undefined
  if (!slot) return
  slot.y = Number(partOffsetY.value)
  partOffsetYValue.textContent = String(Math.round(slot.y))
})

partRotation.addEventListener('input', () => {
  const slot = selectedPartId ? slotForPart(selectedPartId) : undefined
  if (!slot) return
  const degrees = Number(partRotation.value)
  slot.rotation = (degrees * Math.PI) / 180
  partRotationValue.textContent = `${Math.round(degrees)}°`
})

partScale.addEventListener('input', () => {
  const slot = selectedPartId ? slotForPart(selectedPartId) : undefined
  if (!slot) return
  const value = Number(partScale.value) / 100
  slot.scaleX = value
  slot.scaleY = value
  partScaleValue.textContent = `${Math.round(value * 100)}%`
})

partFlipX.addEventListener('click', () => {
  const slot = selectedPartId ? slotForPart(selectedPartId) : undefined
  if (!slot) return
  slot.flipX = !slot.flipX
  setFlipState(partFlipX, Boolean(slot.flipX))
})

partFlipY.addEventListener('click', () => {
  const slot = selectedPartId ? slotForPart(selectedPartId) : undefined
  if (!slot) return
  slot.flipY = !slot.flipY
  setFlipState(partFlipY, Boolean(slot.flipY))
})

partResetBtn.addEventListener('click', () => {
  const slot = selectedPartId ? slotForPart(selectedPartId) : undefined
  if (!slot) return
  resetSlotTransform(slot)
  syncEditor()
})

for (const button of partEditor.querySelectorAll<HTMLButtonElement>('[data-move]')) {
  button.addEventListener('click', () => {
    if (!currentPack || !selectedPartId) return
    const slot = slotForPart(selectedPartId)
    if (!slot) return
    if (moveSlot(currentPack.rig, slot.id, button.dataset.move as SlotMove)) renderParts()
  })
}

partSliceBtn.addEventListener('click', () => {
  if (!selectedPartId) return
  openSliceDialog('replace', selectedPartId)
})

partDeleteBtn.addEventListener('click', () => {
  if (!currentPack || !selectedPartId) return
  const part = partById(selectedPartId)
  if (!part) return
  if (currentPack.parts.length <= 1) {
    showToast(tr('studio.toastLastPart'))
    return
  }
  const confirmed = window.confirm(
    tr('studio.confirmDeletePart', { name: partDisplayName(part, lang) })
  )
  if (!confirmed) return
  if (!removePart(currentPack, selectedPartId)) {
    showToast(tr('studio.toastLastPart'))
    return
  }
  clearPartSelection()
  void refreshPartImages().then(() => {
    renderParts()
    showToast(tr('studio.toastPartDeleted'))
  })
})

/* ---------- 手动切图 ---------- */

const FACE_LABELS: PartLabel[] = ['eyeL', 'eyeR', 'mouth']

function sliceToolPoints(session: SliceSession): Point[] {
  return session.tool === 'pen' ? session.penPoints : session.lassoPoints
}

function sliceToolClosed(session: SliceSession): boolean {
  return session.tool === 'pen' ? session.penClosed : session.lassoClosed
}

function clearSliceSelection(session: SliceSession): void {
  session.rect = null
  session.rectDrag = null
  session.penPoints = []
  session.penHover = null
  session.penClosed = false
  session.penDragVertex = null
  session.lassoPoints = []
  session.lassoClosed = false
  session.lassoDragging = false
}

function hasSliceSelection(session: SliceSession): boolean {
  return (
    session.rect !== null ||
    session.penPoints.length > 0 ||
    session.lassoPoints.length > 0 ||
    session.penClosed ||
    session.lassoClosed
  )
}

interface SliceSelectionInfo {
  ready: boolean
  rect: Rect | null
  polygon: Point[] | null
  readout: string
}

function sliceSelectionInfo(session: SliceSession): SliceSelectionInfo {
  const image = session.imageData
  if (!image) return { ready: false, rect: null, polygon: null, readout: '--' }
  if (session.tool === 'rect') {
    const rect = session.rect
    if (rect && rect.width >= 1 && rect.height >= 1) {
      return {
        ready: rect.width >= MIN_SLICE_SIZE && rect.height >= MIN_SLICE_SIZE,
        rect,
        polygon: null,
        readout: tr('studio.sliceReadout', {
          w: Math.round(rect.width),
          h: Math.round(rect.height)
        })
      }
    }
    return { ready: false, rect: null, polygon: null, readout: tr('studio.sliceEmpty') }
  }
  const points = sliceToolPoints(session)
  if (points.length === 0) {
    return { ready: false, rect: null, polygon: null, readout: tr('studio.sliceEmpty') }
  }
  if (!sliceToolClosed(session)) {
    return {
      ready: false,
      rect: null,
      polygon: null,
      readout:
        session.tool === 'pen'
          ? tr('studio.sliceDraft', { n: points.length })
          : tr('studio.sliceEmpty')
    }
  }
  const bounds = polygonBounds(points, image.width, image.height)
  const ready = isUsablePolygon(points, image.width, image.height)
  if (!bounds) return { ready: false, rect: null, polygon: null, readout: tr('studio.sliceEmpty') }
  return {
    ready,
    rect: bounds,
    polygon: points,
    readout: ready
      ? tr('studio.sliceReadout', { w: bounds.width, h: bounds.height })
      : tr('studio.sliceTooSmall')
  }
}

function sliceViewScale(session: SliceSession): number {
  return session.scale * session.zoom
}

function updateSliceZoomLabel(session: SliceSession): void {
  sliceZoomValue.textContent = `${Math.round(session.zoom * 100)}%`
}

function clampSlicePan(session: SliceSession): void {
  const viewW = Math.max(1, sliceStage.clientWidth)
  const viewH = Math.max(1, sliceStage.clientHeight)
  const wrapW = session.baseW * session.zoom
  const wrapH = session.baseH * session.zoom
  const maxX = Math.max(0, (viewW + wrapW) / 2 - 48)
  const maxY = Math.max(0, (viewH + wrapH) / 2 - 48)
  session.pan.x = clamp(session.pan.x, -maxX, maxX)
  session.pan.y = clamp(session.pan.y, -maxY, maxY)
}

function applySliceView(session: SliceSession): void {
  sliceWrap.style.width = `${session.baseW}px`
  sliceWrap.style.height = `${session.baseH}px`
  sliceWrap.style.transform = `translate(${session.pan.x.toFixed(2)}px, ${session.pan.y.toFixed(2)}px) scale(${session.zoom})`
  updateSliceZoomLabel(session)
  updateSliceOverlay()
}

function sliceZoomAt(session: SliceSession, nextZoom: number, clientX: number, clientY: number): void {
  const zoom = clamp(nextZoom, SLICE_ZOOM_MIN, SLICE_ZOOM_MAX)
  if (Math.abs(zoom - session.zoom) < 0.0001) return
  const rect = sliceCanvas.getBoundingClientRect()
  const localX = (clientX - rect.left) / session.zoom
  const localY = (clientY - rect.top) / session.zoom
  const nextLeft = clientX - localX * zoom
  const nextTop = clientY - localY * zoom
  session.pan.x += nextLeft - rect.left
  session.pan.y += nextTop - rect.top
  session.zoom = zoom
  clampSlicePan(session)
  applySliceView(session)
}

function stepSliceZoom(direction: 1 | -1): void {
  const session = sliceSession
  if (!session?.imageData) return
  const next =
    direction > 0
      ? SLICE_ZOOM_STOPS.find((stop) => stop > session.zoom + 0.001) ?? SLICE_ZOOM_MAX
      : [...SLICE_ZOOM_STOPS].reverse().find((stop) => stop < session.zoom - 0.001) ??
        SLICE_ZOOM_MIN
  const rect = sliceStage.getBoundingClientRect()
  sliceZoomAt(session, next, rect.left + rect.width / 2, rect.top + rect.height / 2)
}

function resetSliceZoom(): void {
  const session = sliceSession
  if (!session) return
  session.zoom = 1
  session.pan = { x: 0, y: 0 }
  applySliceView(session)
}

function endSlicePan(event: PointerEvent): void {
  if (!slicePanDrag || event.pointerId !== slicePanDrag.pointerId) return
  slicePanDrag = null
  sliceStage.classList.remove('panning')
  try {
    sliceStage.releasePointerCapture(event.pointerId)
  } catch {
    // Ignore if capture was already released.
  }
}

function renderSliceVertices(session: SliceSession): void {
  sliceVertices.innerHTML = ''
  if (session.tool !== 'pen' || !session.imageData) return
  const viewScale = sliceViewScale(session)
  const radius = 5 / viewScale
  const firstHover =
    !session.penClosed &&
    session.penPoints.length >= 3 &&
    session.penHover !== null &&
    distanceBetween(session.penHover, session.penPoints[0]) <= 10 / viewScale
  session.penPoints.forEach((point, index) => {
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
    circle.setAttribute('cx', point.x.toFixed(2))
    circle.setAttribute('cy', point.y.toFixed(2))
    const big = index === session.penDragVertex || (index === 0 && firstHover)
    circle.setAttribute('r', (big ? radius * 1.35 : radius).toFixed(2))
    let cls = 'slice-vertex'
    if (index === 0 && (session.penClosed || firstHover)) cls += ' first'
    if (index === session.penDragVertex) cls += ' dragging'
    circle.setAttribute('class', cls)
    sliceVertices.appendChild(circle)
  })
}

function updateSliceOverlay(): void {
  const session = sliceSession
  if (!session) return
  const image = session.imageData
  const rect = session.tool === 'rect' ? session.rect : null
  const rectVisible = Boolean(rect && rect.width >= 1 && rect.height >= 1)
  sliceBox.classList.toggle('hidden', !rectVisible)
  if (rect && rectVisible) {
    sliceBox.style.left = `${rect.x * session.scale}px`
    sliceBox.style.top = `${rect.y * session.scale}px`
    sliceBox.style.width = `${rect.width * session.scale}px`
    sliceBox.style.height = `${rect.height * session.scale}px`
  }

  const points = session.tool === 'rect' ? [] : sliceToolPoints(session)
  const closed = session.tool !== 'rect' && sliceToolClosed(session)
  const showSvg = Boolean(image && points.length > 0)
  sliceShape.classList.toggle('hidden', !showSvg)
  if (showSvg && image) {
    sliceShape.setAttribute('viewBox', `0 0 ${image.width} ${image.height}`)
    const format = (list: Point[]) =>
      list.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ')
    if (closed && points.length >= 3) {
      slicePoly.setAttribute('points', format(points))
      slicePoly.classList.remove('hidden')
      slicePolyLine.classList.add('hidden')
      sliceCloseHint.classList.add('hidden')
      const outline = points
        .map(
          (point, index) =>
            `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`
        )
        .join(' ')
      sliceShade.setAttribute(
        'd',
        `M 0 0 H ${image.width} V ${image.height} H 0 Z ${outline} Z`
      )
      sliceShade.classList.remove('hidden')
    } else {
      slicePoly.classList.add('hidden')
      sliceShade.classList.add('hidden')
      const preview = [...points]
      if (session.tool === 'pen' && session.penHover) preview.push(session.penHover)
      slicePolyLine.setAttribute('points', format(preview))
      slicePolyLine.classList.remove('hidden')
      if (session.tool === 'pen' && !session.penClosed && points.length >= 3) {
        const anchor = session.penHover ?? points[points.length - 1]
        sliceCloseHint.setAttribute('x1', anchor.x.toFixed(2))
        sliceCloseHint.setAttribute('y1', anchor.y.toFixed(2))
        sliceCloseHint.setAttribute('x2', points[0].x.toFixed(2))
        sliceCloseHint.setAttribute('y2', points[0].y.toFixed(2))
        sliceCloseHint.classList.remove('hidden')
      } else {
        sliceCloseHint.classList.add('hidden')
      }
    }
    renderSliceVertices(session)
  } else {
    sliceVertices.innerHTML = ''
  }

  const info = sliceSelectionInfo(session)
  sliceReadout.textContent = info.readout
  sliceConfirm.disabled = !info.ready
}

function updateSliceToolUi(): void {
  const session = sliceSession
  if (!session) return
  for (const button of sliceTools.querySelectorAll<HTMLButtonElement>('[data-slice-tool]')) {
    const active = button.dataset.sliceTool === session.tool
    button.classList.toggle('active', active)
    button.setAttribute('aria-pressed', String(active))
  }
  sliceWrap.dataset.tool = session.tool
  sliceHint.textContent =
    session.tool === 'pen'
      ? tr('studio.sliceHintPen')
      : session.tool === 'lasso'
        ? tr('studio.sliceHintLasso')
        : tr('studio.sliceHint')
}

function updateSliceFaceNote(): void {
  const session = sliceSession
  if (!session) return
  const isFace = FACE_LABELS.includes(sliceLabel.value as PartLabel)
  sliceFaceNote.textContent = isFace ? tr('studio.sliceFaceNote') : ''
  sliceFaceNote.classList.toggle('hidden', !isFace)
}

function setSliceSourceButtons(): void {
  const session = sliceSession
  if (!session) return
  sliceSourceToggle.classList.toggle('hidden', session.sources.length < 2)
  for (const button of sliceSourceToggle.querySelectorAll<HTMLButtonElement>(
    '[data-slice-source]'
  )) {
    const key = button.dataset.sliceSource as SliceSourceKey
    const available = session.sources.some((source) => source.key === key)
    button.classList.toggle('hidden', !available)
    const active = key === session.activeKey
    button.classList.toggle('active', active)
    button.setAttribute('aria-pressed', String(active))
  }
}

function refreshSliceDialogTexts(): void {
  const session = sliceSession
  if (!session) return
  const target = session.targetPartId ? partById(session.targetPartId) : undefined
  const targetName = target ? partDisplayName(target, lang) : ''
  sliceTitle.textContent =
    session.mode === 'replace'
      ? tr('studio.sliceTitleReplace', { name: targetName })
      : tr('studio.sliceTitleAdd')
  sliceReplaceNote.textContent =
    session.mode === 'replace' ? tr('studio.sliceReplaceNote', { name: targetName }) : ''
  sliceConfirm.textContent =
    session.mode === 'replace' ? tr('studio.sliceConfirmReplace') : tr('studio.sliceConfirmAdd')
  rebuildLabelOptions(sliceLabel, sliceLabel.value || target?.label || 'accessory')
  rebuildBoneOptions(sliceBone, sliceBone.value)
  updateSliceToolUi()
  updateSliceFaceNote()
  updateSliceOverlay()
}

async function loadSliceSource(): Promise<void> {
  const session = sliceSession
  const pack = currentPack
  if (!session || !pack) return
  const source = session.sources.find((item) => item.key === session.activeKey)
  if (!source) return
  const token = session.token
  sliceWrap.classList.add('hidden')
  sliceBox.classList.add('hidden')
  sliceShape.classList.add('hidden')
  sliceLoading.classList.remove('hidden')
  sliceReadout.textContent = '--'
  sliceConfirm.disabled = true
  try {
    const imageData = await imageDataFromSource(source.dataUrl, 768)
    if (!sliceSession || sliceSession !== session || session.token !== token) return
    session.imageData = imageData
    if (source.key === 'matted') {
      session.mapping = computeSliceMapping(imageData)
      session.cutoutSize = { width: imageData.width, height: imageData.height }
    } else if (!session.mapping || !session.cutoutSize) {
      if (pack.mattedImageDataUrl) {
        const cutout = await imageDataFromSource(pack.mattedImageDataUrl, 768)
        if (!sliceSession || sliceSession !== session || session.token !== token) return
        session.mapping = computeSliceMapping(cutout)
        session.cutoutSize = { width: cutout.width, height: cutout.height }
      } else {
        session.mapping = computeSliceMapping(imageData)
        session.cutoutSize = { width: imageData.width, height: imageData.height }
      }
    }
    clearSliceSelection(session)
    slicePanDrag = null
    sliceStage.classList.remove('panning')
    sliceCanvas.width = imageData.width
    sliceCanvas.height = imageData.height
    const ctx = sliceCanvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布')
    ctx.putImageData(imageData, 0, 0)
    const availW = Math.max(120, sliceStage.clientWidth - 20)
    const availH = Math.max(120, sliceStage.clientHeight - 20)
    const scale = Math.min(availW / imageData.width, availH / imageData.height, 2)
    session.scale = Math.max(0.05, scale)
    session.baseW = Math.max(1, Math.round(imageData.width * session.scale))
    session.baseH = Math.max(1, Math.round(imageData.height * session.scale))
    session.zoom = 1
    session.pan = { x: 0, y: 0 }
    sliceCanvas.style.width = `${session.baseW}px`
    sliceCanvas.style.height = `${session.baseH}px`
    sliceWrap.style.width = `${session.baseW}px`
    sliceWrap.style.height = `${session.baseH}px`
    setSliceSourceButtons()
    updateSliceToolUi()
    sliceLoading.classList.add('hidden')
    sliceWrap.classList.remove('hidden')
    applySliceView(session)
  } catch (error) {
    if (!sliceSession || sliceSession !== session) return
    closeSliceDialog()
    showToast(
      error instanceof Error ? localizeError(error.message, lang) : tr('studio.toastSliceLoadFail')
    )
  }
}

function openSliceDialog(mode: 'add' | 'replace', targetPartId?: string): void {
  const pack = currentPack
  if (!pack) return
  const sources: SliceSource[] = []
  if (pack.mattedImageDataUrl) sources.push({ key: 'matted', dataUrl: pack.mattedImageDataUrl })
  if (pack.sourceImageDataUrl) sources.push({ key: 'source', dataUrl: pack.sourceImageDataUrl })
  if (!sources.length) {
    showToast(tr('studio.toastNoSource'))
    return
  }
  setViewMenuOpen(false)
  const target = targetPartId ? partById(targetPartId) : undefined
  sliceSession = {
    mode,
    targetPartId: target?.id ?? null,
    sources,
    activeKey: sources[0].key,
    imageData: null,
    mapping: null,
    cutoutSize: null,
    scale: 1,
    zoom: 1,
    pan: { x: 0, y: 0 },
    baseW: 1,
    baseH: 1,
    token: (sliceSession?.token ?? 0) + 1,
    tool: preferredSliceTool,
    rect: null,
    rectDrag: null,
    penPoints: [],
    penHover: null,
    penClosed: false,
    penDragVertex: null,
    lassoPoints: [],
    lassoClosed: false,
    lassoDragging: false
  }
  slicePanDrag = null
  sliceStage.classList.remove('panning')
  sliceZoomValue.textContent = '100%'
  sliceLabelField.classList.remove('hidden')
  sliceBoneField.classList.toggle('hidden', mode === 'replace')
  sliceReplaceNote.classList.toggle('hidden', mode !== 'replace')
  const defaultLabel = target?.label ?? 'accessory'
  rebuildLabelOptions(sliceLabel, defaultLabel)
  rebuildBoneOptions(sliceBone, defaultBoneForLabel(defaultLabel))
  sliceBox.classList.add('hidden')
  sliceShape.classList.add('hidden')
  sliceWrap.classList.add('hidden')
  sliceLoading.classList.remove('hidden')
  refreshSliceDialogTexts()
  sliceDialog.classList.remove('hidden')
  sliceClose.focus()
  void loadSliceSource()
}

function closeSliceDialog(): void {
  sliceSession = null
  slicePanDrag = null
  sliceSpaceHeld = false
  sliceStage.classList.remove('panning', 'pan-ready')
  sliceWrap.style.transform = ''
  sliceDialog.classList.add('hidden')
  sliceWrap.classList.add('hidden')
  sliceBox.classList.add('hidden')
  sliceShape.classList.add('hidden')
  sliceVertices.innerHTML = ''
}

function slicePointFromEvent(event: PointerEvent): Point {
  const session = sliceSession
  if (!session?.imageData) return { x: 0, y: 0 }
  const rect = sliceCanvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
  const x = ((event.clientX - rect.left) / rect.width) * session.imageData.width
  const y = ((event.clientY - rect.top) / rect.height) * session.imageData.height
  return {
    x: Math.max(0, Math.min(session.imageData.width, x)),
    y: Math.max(0, Math.min(session.imageData.height, y))
  }
}

function sliceVertexAt(session: SliceSession, point: Point, radiusPx: number): number {
  if (session.tool !== 'pen') return -1
  const limit = radiusPx / sliceViewScale(session)
  let best = -1
  let bestDistance = limit
  session.penPoints.forEach((vertex, index) => {
    const distance = distanceBetween(vertex, point)
    if (distance <= bestDistance) {
      bestDistance = distance
      best = index
    }
  })
  return best
}

sliceZoomOut.addEventListener('click', () => stepSliceZoom(-1))
sliceZoomIn.addEventListener('click', () => stepSliceZoom(1))
sliceZoomReset.addEventListener('click', () => resetSliceZoom())

sliceStage.addEventListener(
  'wheel',
  (event) => {
    const session = sliceSession
    if (!session?.imageData) return
    event.preventDefault()
    const step = event.deltaMode === 1 ? 0.08 : 0.0015
    const factor = clamp(Math.exp(-event.deltaY * step), 0.8, 1.25)
    sliceZoomAt(session, session.zoom * factor, event.clientX, event.clientY)
  },
  { passive: false }
)

sliceStage.addEventListener(
  'pointerdown',
  (event) => {
    const session = sliceSession
    if (!session?.imageData) return
    const wantPan = event.button === 1 || (event.button === 0 && sliceSpaceHeld)
    if (!wantPan) return
    event.preventDefault()
    event.stopPropagation()
    slicePanDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX: session.pan.x,
      panY: session.pan.y
    }
    sliceStage.classList.add('panning')
    try {
      sliceStage.setPointerCapture(event.pointerId)
    } catch {
      // Ignore if capture is unavailable.
    }
  },
  true
)

sliceStage.addEventListener('pointermove', (event) => {
  const session = sliceSession
  if (!slicePanDrag || !session || event.pointerId !== slicePanDrag.pointerId) return
  session.pan.x = slicePanDrag.panX + event.clientX - slicePanDrag.startX
  session.pan.y = slicePanDrag.panY + event.clientY - slicePanDrag.startY
  clampSlicePan(session)
  applySliceView(session)
})

sliceStage.addEventListener('pointerup', endSlicePan)
sliceStage.addEventListener('pointercancel', endSlicePan)

sliceWrap.addEventListener('pointerdown', (event) => {
  const session = sliceSession
  if (event.button !== 0 || sliceSpaceHeld || !session?.imageData) return
  const point = slicePointFromEvent(event)
  if (session.tool === 'rect') {
    session.rectDrag = { startX: point.x, startY: point.y }
    session.rect = { x: point.x, y: point.y, width: 0, height: 0 }
  } else if (session.tool === 'pen') {
    const first = session.penPoints[0]
    const nearFirst =
      !session.penClosed &&
      session.penPoints.length >= 3 &&
      first !== undefined &&
      distanceBetween(point, first) <= 10 / sliceViewScale(session)
    if (nearFirst) {
      session.penClosed = true
      session.penHover = null
      session.penDragVertex = null
    } else if (session.penClosed) {
      const vertex = sliceVertexAt(session, point, 9)
      if (vertex >= 0) {
        session.penDragVertex = vertex
      } else {
        session.penPoints = [point]
        session.penClosed = false
        session.penHover = null
        session.penDragVertex = 0
      }
    } else {
      const vertex = sliceVertexAt(session, point, 9)
      if (vertex >= 0) {
        session.penDragVertex = vertex
      } else {
        const last = session.penPoints[session.penPoints.length - 1]
        if (!last || distanceBetween(last, point) > 2 / sliceViewScale(session)) {
          session.penPoints.push(point)
        }
        session.penDragVertex = session.penPoints.length - 1
      }
    }
  } else {
    session.lassoPoints = [point]
    session.lassoClosed = false
    session.lassoDragging = true
  }
  try {
    sliceWrap.setPointerCapture(event.pointerId)
  } catch {
    // Ignore if capture is unavailable.
  }
  updateSliceOverlay()
  event.preventDefault()
})

sliceWrap.addEventListener('pointermove', (event) => {
  const session = sliceSession
  if (!session?.imageData) return
  const point = slicePointFromEvent(event)
  if (session.tool === 'rect') {
    if (!session.rectDrag) return
    session.rect = {
      x: Math.min(session.rectDrag.startX, point.x),
      y: Math.min(session.rectDrag.startY, point.y),
      width: Math.abs(point.x - session.rectDrag.startX),
      height: Math.abs(point.y - session.rectDrag.startY)
    }
  } else if (session.tool === 'pen') {
    if (session.penDragVertex !== null) {
      if (session.penPoints[session.penDragVertex]) {
        session.penPoints[session.penDragVertex] = point
      }
    } else if (!session.penClosed) {
      session.penHover = point
    }
  } else {
    if (!session.lassoDragging) return
    const last = session.lassoPoints[session.lassoPoints.length - 1]
    if (!last || distanceBetween(last, point) >= 2 / sliceViewScale(session)) {
      session.lassoPoints.push(point)
    }
  }
  updateSliceOverlay()
})

sliceWrap.addEventListener('dblclick', (event) => {
  const session = sliceSession
  if (!session || session.tool !== 'pen' || session.penClosed || !session.imageData) return
  if (session.penPoints.length >= 4) {
    const last = session.penPoints[session.penPoints.length - 1]
    const prev = session.penPoints[session.penPoints.length - 2]
    if (distanceBetween(last, prev) <= 3 / sliceViewScale(session)) session.penPoints.pop()
  }
  if (session.penPoints.length >= 3) {
    session.penClosed = true
    session.penHover = null
    session.penDragVertex = null
    updateSliceOverlay()
  }
  event.preventDefault()
})

function endSlicePointer(event: PointerEvent): void {
  const session = sliceSession
  if (!session) return
  if (session.tool === 'rect') {
    if (!session.rectDrag) return
    session.rectDrag = null
    if (
      session.rect &&
      (session.rect.width < MIN_SLICE_SIZE || session.rect.height < MIN_SLICE_SIZE)
    ) {
      session.rect = null
    }
  } else if (session.tool === 'pen') {
    if (session.penDragVertex === null) return
    session.penDragVertex = null
  } else {
    if (!session.lassoDragging) return
    session.lassoDragging = false
    const image = session.imageData
    if (image && isUsablePolygon(session.lassoPoints, image.width, image.height)) {
      session.lassoClosed = true
    } else {
      session.lassoPoints = []
      session.lassoClosed = false
    }
  }
  try {
    sliceWrap.releasePointerCapture(event.pointerId)
  } catch {
    // Ignore if capture was already released.
  }
  updateSliceOverlay()
}

sliceWrap.addEventListener('pointerup', endSlicePointer)
sliceWrap.addEventListener('pointercancel', endSlicePointer)
window.addEventListener('pointerup', (event) => {
  const session = sliceSession
  if (!session) return
  if (session.rectDrag || session.penDragVertex !== null || session.lassoDragging) {
    endSlicePointer(event)
  }
})
window.addEventListener('pointercancel', (event) => {
  const session = sliceSession
  if (!session) return
  if (session.rectDrag || session.penDragVertex !== null || session.lassoDragging) {
    endSlicePointer(event)
  }
})

function closePenPolygon(): boolean {
  const session = sliceSession
  if (!session || session.tool !== 'pen' || session.penClosed) return false
  if (session.penPoints.length < 3) return false
  session.penClosed = true
  session.penHover = null
  session.penDragVertex = null
  updateSliceOverlay()
  return true
}

async function confirmSlice(): Promise<void> {
  const session = sliceSession
  const pack = currentPack
  if (!session || !pack || !session.imageData || !session.mapping) return
  const info = sliceSelectionInfo(session)
  if (!info.ready || !info.rect) {
    showToast(tr('studio.toastSliceEmpty'))
    return
  }
  const image = session.imageData
  const x = Math.max(0, Math.min(image.width - 1, Math.round(info.rect.x)))
  const y = Math.max(0, Math.min(image.height - 1, Math.round(info.rect.y)))
  const rect: Rect = {
    x,
    y,
    width: Math.max(1, Math.min(image.width - x, Math.round(info.rect.width))),
    height: Math.max(1, Math.min(image.height - y, Math.round(info.rect.height)))
  }
  if (rect.width < MIN_SLICE_SIZE || rect.height < MIN_SLICE_SIZE) {
    showToast(tr('studio.toastSliceTooSmall'))
    return
  }
  let dataUrl: string
  try {
    dataUrl = cropImageDataToDataUrl(image, rect, info.polygon ?? undefined)
  } catch (error) {
    showToast(
      error instanceof Error ? localizeError(error.message, lang) : tr('studio.toastProcessFail')
    )
    return
  }
  const design = mapSliceRectFromSource(
    rect,
    session.imageData,
    session.cutoutSize ?? session.imageData,
    session.mapping
  )

  if (session.mode === 'replace' && session.targetPartId) {
    const label = sliceLabel.value as PartLabel
    if (!replacePartImage(pack, session.targetPartId, {
      dataUrl,
      width: design.width,
      height: design.height
    })) {
      closeSliceDialog()
      return
    }
    repositionPart(pack, session.targetPartId, design.centerX, design.centerY)
    relabelPart(pack, session.targetPartId, label)
    await refreshPartImages()
    closeSliceDialog()
    renderParts()
    showToast(tr('studio.toastSliceReplaced'))
    return
  }

  const label = sliceLabel.value as PartLabel
  let bone = sliceBone.value
  if (!pack.rig.bones.some((item) => item.id === bone)) bone = pack.rig.bones[0]?.id ?? 'root'
  const seed = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`
  const { part } = addPartFromSlice(pack, {
    label,
    bone,
    dataUrl,
    width: design.width,
    height: design.height,
    centerX: design.centerX,
    centerY: design.centerY,
    idSeed: seed
  })
  normalizeSlotOrder(pack.rig)
  await refreshPartImages()
  closeSliceDialog()
  selectedPartId = part.id
  workbench.classList.add('part-editing')
  partEditor.classList.remove('hidden')
  applyLayoutVars()
  renderParts()
  showToast(tr('studio.toastSliceAdded', { name: partDisplayName(part, lang) }))
}

sliceAddBtn.addEventListener('click', () => openSliceDialog('add'))

sliceClose.addEventListener('click', () => closeSliceDialog())
sliceCancel.addEventListener('click', () => closeSliceDialog())
sliceDialog.addEventListener('click', (event) => {
  if (event.target === sliceDialog) closeSliceDialog()
})
sliceConfirm.addEventListener('click', () => void confirmSlice())

sliceTools.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-slice-tool]')
  if (!button || !sliceSession) return
  const tool = button.dataset.sliceTool as SliceTool
  if (tool === sliceSession.tool) return
  sliceSession.tool = tool
  preferredSliceTool = tool
  clearSliceSelection(sliceSession)
  updateSliceToolUi()
  updateSliceOverlay()
})

sliceSourceToggle.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-slice-source]')
  if (!button || !sliceSession) return
  const key = button.dataset.sliceSource as SliceSourceKey
  if (key === sliceSession.activeKey) return
  if (!sliceSession.sources.some((source) => source.key === key)) return
  sliceSession.activeKey = key
  void loadSliceSource()
})

sliceLabel.addEventListener('change', () => {
  const session = sliceSession
  if (!session) return
  if (session.mode === 'add') {
    rebuildBoneOptions(sliceBone, defaultBoneForLabel(sliceLabel.value as PartLabel))
  }
  updateSliceFaceNote()
})

function renderPetList(): void {
  petCount.textContent = String(savedPets.length)
  petList.innerHTML = ''
  if (!savedPets.length) {
    const empty = document.createElement('div')
    empty.className = 'pet-empty'
    empty.textContent = tr('studio.petEmpty')
    petList.appendChild(empty)
    return
  }
  for (const summary of savedPets) {
    const item = document.createElement('div')
    item.className = `pet-item${summary.id === activeId ? ' active' : ''}`
    item.role = 'button'
    item.tabIndex = 0

    const thumb = document.createElement('div')
    thumb.className = 'pet-thumb'
    const displayName = localizePetName(summary.name, lang)
    thumb.textContent = (displayName || tr('studio.petThumbFallback')).slice(0, 1)

    const meta = document.createElement('div')
    meta.className = 'pet-meta'
    const name = document.createElement('div')
    name.className = 'pet-name'
    name.textContent = displayName
    const sub = document.createElement('div')
    sub.className = 'pet-sub'
    sub.textContent = tr('studio.petSub', {
      score: Math.round(summary.fitScore),
      n: summary.partCount
    })
    meta.append(name, sub)

    const remove = document.createElement('button')
    remove.className = 'pet-delete'
    remove.type = 'button'
    remove.title = tr('studio.deleteTitle')
    remove.setAttribute('aria-label', tr('studio.deleteAria', { name: displayName }))
    remove.textContent = '×'
    remove.addEventListener('click', async (event) => {
      event.stopPropagation()
      await deleteSavedPet(summary)
    })

    const activate = async () => {
      const result = await window.petApi.activatePet(summary.id)
      if (!result.ok) {
        showToast(result.error ?? tr('studio.toastSwitchFail'))
        return
      }
      const pack = await window.petApi.getActivePet()
      if (pack) await setPack(pack)
      activeId = summary.id
      await refreshPetList()
      showToast(tr('studio.toastSummoned'))
    }

    item.addEventListener('click', () => void activate())
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        void activate()
      }
    })
    item.append(thumb, meta, remove)
    petList.appendChild(item)
  }
}

async function refreshPetList(): Promise<void> {
  savedPets = await window.petApi.listPets()
  renderPetList()
}

async function deleteSavedPet(summary: PetSummary): Promise<void> {
  const confirmed = window.confirm(tr('studio.confirmDelete', { name: localizePetName(summary.name, lang) }))
  if (!confirmed) return
  const result = await window.petApi.deletePet(summary.id)
  if (!result.ok) {
    showToast(result.error ?? tr('studio.toastDeleteFail'))
    return
  }
  if (currentPack?.id === summary.id) {
    const active = await window.petApi.getActivePet()
    if (active) await setPack(active)
    else showUploadState()
  }
  await refreshPetList()
  showToast(tr('studio.toastDeleted'))
}

async function setPack(pack: PetPack): Promise<void> {
  if (boneEditMode) setBoneEditMode(false)
  closeSliceDialog()
  clearPartSelection()
  resetPreviewZoom()
  currentPack = pack
  currentImages = await loadPartImages(pack)
  activeId = pack.id

  if (pack.sourceImageDataUrl) sourcePreview.src = pack.sourceImageDataUrl
  else sourcePreview.removeAttribute('src')
  const sourceBox = sourcePreview.parentElement
  if (sourceBox) {
    sourceBox.classList.toggle('empty', !pack.sourceImageDataUrl)
    sourceBox.setAttribute('data-empty-text', tr('studio.sourceEmpty'))
  }
  petName.value = pack.name

  renderParts()
  updateReport()

  uploadCard.classList.add('hidden')
  workbench.classList.remove('hidden')
  changeImageBtn.classList.remove('hidden')
  viewMenuWrap.classList.remove('hidden')
  working.classList.add('hidden')
  clampLayoutPrefs()
  previewStart = performance.now()
  startPreviewLoop()
}

function startPreviewLoop(): void {
  if (previewRaf) return
  previewRaf = requestAnimationFrame(previewFrame)
}

function syncPreviewMeta(): void {
  if (!currentPack) return
  if (boneEditMode) {
    previewState.textContent = 'rig'
    previewNote.textContent = tr('studio.bonesHint')
    return
  }
  const abstract = Math.max(0, Math.min(100, Math.round(currentPack.rig.abstractLevel)))
  previewState.textContent = abstract >= 70 ? 'abstract' : 'idle'
  previewNote.textContent =
    abstract >= 70
      ? tr('studio.noteFeral')
      : abstract >= 30
        ? tr('studio.noteOff')
        : tr('studio.noteDefault')
}

function jointWorldPositions(): Map<string, { x: number; y: number }> {
  const joints = new Map<string, { x: number; y: number }>()
  if (!currentPack) return joints
  const matrices = computeBoneMatrices(currentPack, { bones: {}, slots: {} })
  for (const id of JOINT_BONES) {
    const matrix = matrices.get(id)
    if (matrix) joints.set(id, { x: matrix[4], y: matrix[5] })
  }
  return joints
}

function setBoneEditMode(on: boolean): void {
  boneEditMode = on
  boneDragId = null
  boneHoverId = null
  boneToggleBtn.classList.toggle('active', on)
  boneToggleBtn.setAttribute('aria-pressed', String(on))
  boneAlignBtn.classList.toggle('hidden', !on)
  previewStage.classList.toggle('bone-mode', on)
  updatePreviewCursor()
  syncPreviewMeta()
  if (on) startPreviewLoop()
}

function clampPreviewPan(x: number, y: number): { x: number; y: number } {
  const limitX = previewSize.w * 0.85
  const limitY = previewSize.h * 0.85
  return { x: clamp(x, -limitX, limitX), y: clamp(y, -limitY, limitY) }
}

function syncPreviewView(): void {
  previewView = {
    scale: previewBaseScale * previewZoom,
    originX: previewSize.w / 2 + previewPan.x,
    originY: previewSize.h * 0.95 + previewPan.y
  }
}

function updatePreviewCursor(): void {
  if (boneDragId || previewPanDrag) {
    previewCanvas.style.cursor = 'grabbing'
    return
  }
  if (boneHoverId) {
    previewCanvas.style.cursor = 'grab'
    return
  }
  previewCanvas.style.cursor = previewZoom !== 1 ? 'grab' : 'default'
}

function updatePreviewZoomLabel(): void {
  previewZoomValue.textContent = `${Math.round(previewZoom * 100)}%`
}

function applyPreviewZoom(nextZoom: number, anchor?: { x: number; y: number }): void {
  const zoom = clamp(nextZoom, PREVIEW_ZOOM_MIN, PREVIEW_ZOOM_MAX)
  if (Math.abs(zoom - previewZoom) < 0.0001) return
  const baseOriginX = previewSize.w / 2
  const baseOriginY = previewSize.h * 0.95
  const ax = anchor ? anchor.x : baseOriginX
  const ay = anchor ? anchor.y : baseOriginY
  if (Math.abs(zoom - 1) < 0.0001) {
    previewZoom = 1
    previewPan = { x: 0, y: 0 }
  } else {
    const worldX = (ax - (baseOriginX + previewPan.x)) / (previewBaseScale * previewZoom)
    const worldY = (ay - (baseOriginY + previewPan.y)) / (previewBaseScale * previewZoom)
    previewPan = clampPreviewPan(
      ax - worldX * previewBaseScale * zoom - baseOriginX,
      ay - worldY * previewBaseScale * zoom - baseOriginY
    )
    previewZoom = zoom
  }
  updatePreviewZoomLabel()
  syncPreviewView()
  updatePreviewCursor()
  startPreviewLoop()
}

function stepPreviewZoom(direction: 1 | -1): void {
  const next =
    direction > 0
      ? PREVIEW_ZOOM_STOPS.find((stop) => stop > previewZoom + 0.001) ?? PREVIEW_ZOOM_MAX
      : [...PREVIEW_ZOOM_STOPS].reverse().find((stop) => stop < previewZoom - 0.001) ??
        PREVIEW_ZOOM_MIN
  applyPreviewZoom(next)
}

function resetPreviewZoom(): void {
  previewZoom = 1
  previewPan = { x: 0, y: 0 }
  previewPanDrag = null
  updatePreviewZoomLabel()
  syncPreviewView()
  updatePreviewCursor()
  startPreviewLoop()
}

function endPreviewPan(event?: PointerEvent): void {
  if (!previewPanDrag) return
  if (event && event.pointerId !== previewPanDrag.pointerId) return
  previewPanDrag = null
  updatePreviewCursor()
}

function jointAt(point: [number, number]): string | null {
  const { scale, originX, originY } = previewView
  let best: string | null = null
  let bestDistance = 16
  for (const [id, world] of jointWorldPositions()) {
    const x = originX + world.x * scale
    const y = originY + world.y * scale
    const distance = Math.hypot(point[0] - x, point[1] - y)
    if (distance <= bestDistance) {
      bestDistance = distance
      best = id
    }
  }
  return best
}

function drawBoneOverlay(ctx: CanvasRenderingContext2D): void {
  if (!currentPack) return
  const { scale, originX, originY } = previewView
  const joints = jointWorldPositions()
  const root: [number, number] = [originX, originY]
  const toScreen = (world: { x: number; y: number }): [number, number] => [
    originX + world.x * scale,
    originY + world.y * scale
  ]

  ctx.save()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = 'rgba(244, 241, 232, 0.6)'
  ctx.setLineDash([5, 4])
  for (const bone of currentPack.rig.bones) {
    if (bone.id === 'root' || !bone.parent) continue
    const end = joints.get(bone.id)
    if (!end) continue
    const start = bone.parent === 'root' ? null : joints.get(bone.parent)
    if (bone.parent !== 'root' && !start) continue
    const a = start ? toScreen(start) : root
    const b = toScreen(end)
    ctx.beginPath()
    ctx.moveTo(a[0], a[1])
    ctx.lineTo(b[0], b[1])
    ctx.stroke()
  }
  ctx.setLineDash([])

  ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  for (const id of JOINT_BONES) {
    const world = joints.get(id)
    if (!world) continue
    const [x, y] = toScreen(world)
    const active = boneDragId === id || boneHoverId === id
    const radius = active ? 8 : 6.5
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fillStyle = active ? '#ffb347' : '#050505'
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()

    const label = boneLabel(id, lang)
    const width = ctx.measureText(label).width
    const labelY = y - radius - 5
    ctx.fillStyle = 'rgba(5, 5, 5, 0.78)'
    ctx.fillRect(x - width / 2 - 4, labelY - 13, width + 8, 15)
    ctx.fillStyle = active ? '#ffb347' : '#f4f1e8'
    ctx.fillText(label, x, labelY)
  }
  ctx.restore()
}

function previewFrame(now: number): void {
  if (
    !currentPack ||
    workbench.classList.contains('hidden') ||
    previewPanel.classList.contains('hidden')
  ) {
    previewRaf = 0
    return
  }
  const rect = previewCanvas.getBoundingClientRect()
  const cssW = Math.max(1, Math.round(rect.width))
  const cssH = Math.max(1, Math.round(rect.height))
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pixelW = Math.round(cssW * dpr)
  const pixelH = Math.round(cssH * dpr)
  if (previewCanvas.width !== pixelW || previewCanvas.height !== pixelH) {
    previewCanvas.width = pixelW
    previewCanvas.height = pixelH
  }
  const ctx = previewCanvas.getContext('2d')
  if (!ctx) {
    previewRaf = 0
    return
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, cssW, cssH)
  previewSize = { w: cssW, h: cssH }
  previewBaseScale = Math.min((cssW * 0.78) / 320, (cssH * 0.86) / 300)
  if (previewZoom !== 1) previewPan = clampPreviewPan(previewPan.x, previewPan.y)
  syncPreviewView()
  if (currentImages.size) {
    const time = (now - previewStart) / 1000
    const pose = boneEditMode
      ? { bones: {}, slots: {} }
      : buildPose(currentPack.rig, 'idle', time, currentPack.rig.abstractLevel, currentPack.parts)
    ctx.save()
    ctx.translate(previewView.originX, previewView.originY)
    ctx.scale(previewView.scale, previewView.scale)
    drawRig(ctx, currentPack, currentImages, pose)
    ctx.restore()
  }
  if (boneEditMode) drawBoneOverlay(ctx)
  previewRaf = requestAnimationFrame(previewFrame)
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(tr('studio.toastReadFail')))
    reader.readAsDataURL(file)
  })
}

async function handleFile(file: File): Promise<void> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp']
  if (!allowed.includes(file.type)) {
    showToast(tr('studio.toastBadType'))
    return
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    showToast(tr('studio.toastTooLarge'))
    return
  }

  const previousPack = currentPack
  uploadCard.classList.remove('hidden')
  workbench.classList.add('hidden')
  changeImageBtn.classList.add('hidden')
  viewMenuWrap.classList.add('hidden')
  uploadEmpty.classList.add('hidden')
  working.classList.remove('hidden')

  try {
    const dataUrl = await readFileAsDataUrl(file)
    setWorkingKey('studio.toastCutout')
    await new Promise((resolve) => window.setTimeout(resolve, 30))

    let mattedDataUrl: string | undefined
    let engine: 'onnx' | 'heuristic' = 'heuristic'
    try {
      const result = await window.petApi.removeBackground(dataUrl)
      if (result.ok && result.dataUrl) {
        mattedDataUrl = result.dataUrl
        engine = 'onnx'
      }
    } catch {
      // Fall through to the local heuristic.
    }

    setWorkingKey('studio.toastSplit')
    await new Promise((resolve) => window.setTimeout(resolve, 30))
    const pack = await buildPetPackFromImage(dataUrl, {
      mattedDataUrl,
      engine,
      name: file.name
    })
    await setPack(pack)
    showToast(engine === 'onnx' ? tr('studio.toastDoneOnnx') : tr('studio.toastDoneHeuristic'))
  } catch (error) {
    if (previousPack) await setPack(previousPack)
    else showUploadState()
    showToast(
      error instanceof Error ? localizeError(error.message, lang) : tr('studio.toastProcessFail')
    )
  }
}

/* ---------- 视图菜单与面板开关 ---------- */

viewMenuBtn.addEventListener('click', (event) => {
  event.stopPropagation()
  setViewMenuOpen(viewMenu.classList.contains('hidden'))
})

document.addEventListener('click', (event) => {
  if (!viewMenuWrap.contains(event.target as Node)) setViewMenuOpen(false)
})

document.addEventListener('keydown', (event) => {
  if (sliceSession) {
    const target = event.target
    const inFormControl =
      target instanceof Element && Boolean(target.closest('input, select, textarea, button'))
    if (event.key === 'Escape') {
      const session = sliceSession
      if (hasSliceSelection(session)) {
        clearSliceSelection(session)
        updateSliceOverlay()
      } else {
        closeSliceDialog()
      }
      event.preventDefault()
      return
    }
    if (event.code === 'Space' || event.key === ' ') {
      const typing = target instanceof Element && Boolean(target.closest('input, select, textarea'))
      if (!typing) {
        if (!sliceSpaceHeld) {
          sliceSpaceHeld = true
          sliceStage.classList.add('pan-ready')
        }
        event.preventDefault()
        return
      }
    }
    if (inFormControl) return
    if (event.key === 'Enter') {
      if (closePenPolygon()) event.preventDefault()
      return
    }
    if (event.key === 'Backspace' || event.key === 'Delete') {
      const session = sliceSession
      if (session.tool === 'pen') {
        if (session.penClosed) {
          clearSliceSelection(session)
        } else if (session.penPoints.length > 0) {
          session.penPoints.pop()
          session.penHover = null
        }
        updateSliceOverlay()
        event.preventDefault()
      } else if (hasSliceSelection(session)) {
        clearSliceSelection(session)
        updateSliceOverlay()
        event.preventDefault()
      }
      return
    }
    return
  }
  if (event.key !== 'Escape') return
  if (!tutorialOverlay.classList.contains('hidden')) {
    closeTutorial()
    return
  }
  setViewMenuOpen(false)
})

document.addEventListener('keyup', (event) => {
  if ((event.code === 'Space' || event.key === ' ') && sliceSpaceHeld) {
    sliceSpaceHeld = false
    sliceStage.classList.remove('pan-ready')
  }
})

window.addEventListener('blur', () => {
  if (sliceSpaceHeld) {
    sliceSpaceHeld = false
    sliceStage.classList.remove('pan-ready')
  }
})

viewMenu.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const item = target.closest<HTMLButtonElement>('.menu-item')
  if (!item) return
  const id = item.dataset.panel as PanelId
  setPanelOpen(id, !panelState[id])
  setViewMenuOpen(false)
})

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-close]')) {
  button.addEventListener('click', () => {
    setPanelOpen(button.dataset.close as PanelId, false)
  })
}

reopenPreviewBtn.addEventListener('click', () => setPanelOpen('preview', true))

/* ---------- 教程与语言 ---------- */

function openTutorial(): void {
  setViewMenuOpen(false)
  tutorialOverlay.classList.remove('hidden')
  tutorialClose.focus()
}

function closeTutorial(): void {
  tutorialOverlay.classList.add('hidden')
  tutorialBtn.focus()
}

tutorialBtn.addEventListener('click', () => openTutorial())
tutorialClose.addEventListener('click', () => closeTutorial())
tutorialOverlay.addEventListener('click', (event) => {
  if (event.target === tutorialOverlay) closeTutorial()
})

langBtn.addEventListener('click', () => {
  const next: Language = lang === 'zh' ? 'en' : 'zh'
  void window.petApi
    .updatePetSettings({ language: next })
    .then((settings) => applyLanguage(settings.language))
    .catch(() => applyLanguage(next))
})

/* ---------- 原图浮窗拖动 ---------- */

let dragState: { pointerId: number; startX: number; startY: number; left: number; top: number } | null = null

function clampSourceWindow(): void {
  if (!sourceWindow.style.left) return
  const area = previewArea.getBoundingClientRect()
  const maxLeft = Math.max(0, area.width - sourceWindow.offsetWidth)
  const maxTop = Math.max(0, area.height - sourceWindow.offsetHeight)
  const left = Math.min(maxLeft, Math.max(0, Number.parseFloat(sourceWindow.style.left) || 0))
  const top = Math.min(maxTop, Math.max(0, Number.parseFloat(sourceWindow.style.top) || 0))
  sourceWindow.style.left = `${left}px`
  sourceWindow.style.top = `${top}px`
}

function endSourceDrag(event: PointerEvent): void {
  if (!dragState || event.pointerId !== dragState.pointerId) return
  dragState = null
  sourceWindow.classList.remove('dragging')
  try {
    sourceHead.releasePointerCapture(event.pointerId)
  } catch {
    // Ignore if capture was already released.
  }
}

sourceHead.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return
  if ((event.target as HTMLElement).closest('button')) return
  const area = previewArea.getBoundingClientRect()
  const rect = sourceWindow.getBoundingClientRect()
  dragState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    left: rect.left - area.left,
    top: rect.top - area.top
  }
  sourceWindow.style.left = `${dragState.left}px`
  sourceWindow.style.top = `${dragState.top}px`
  sourceWindow.style.right = 'auto'
  sourceWindow.classList.add('dragging')
  sourceHead.setPointerCapture(event.pointerId)
})

sourceHead.addEventListener('pointermove', (event) => {
  if (!dragState || event.pointerId !== dragState.pointerId) return
  const area = previewArea.getBoundingClientRect()
  const maxLeft = Math.max(0, area.width - sourceWindow.offsetWidth)
  const maxTop = Math.max(0, area.height - sourceWindow.offsetHeight)
  const left = Math.min(maxLeft, Math.max(0, dragState.left + event.clientX - dragState.startX))
  const top = Math.min(maxTop, Math.max(0, dragState.top + event.clientY - dragState.startY))
  sourceWindow.style.left = `${left}px`
  sourceWindow.style.top = `${top}px`
})

sourceHead.addEventListener('pointerup', endSourceDrag)
sourceHead.addEventListener('pointercancel', endSourceDrag)

sourceHead.addEventListener('dblclick', (event) => {
  if ((event.target as HTMLElement).closest('button')) return
  sourceWindow.style.left = ''
  sourceWindow.style.top = ''
  sourceWindow.style.right = ''
})

new ResizeObserver(() => clampSourceWindow()).observe(previewArea)

/* ---------- 上传、滑块、保存 ---------- */

chooseBtn.addEventListener('click', () => fileInput.click())
changeImageBtn.addEventListener('click', () => fileInput.click())
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  fileInput.value = ''
  if (file) void handleFile(file)
})

uploadCard.addEventListener('dragover', (event) => {
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  uploadCard.classList.add('dragging')
})

uploadCard.addEventListener('dragleave', () => {
  uploadCard.classList.remove('dragging')
})

uploadCard.addEventListener('drop', (event) => {
  event.preventDefault()
  uploadCard.classList.remove('dragging')
  const file = event.dataTransfer?.files?.[0]
  if (file) void handleFile(file)
})

abstractSlider.addEventListener('input', () => {
  if (!currentPack) return
  currentPack.rig.abstractLevel = Number(abstractSlider.value)
  updateReport()
})

stretchSlider.addEventListener('input', () => {
  if (!currentPack) return
  currentPack.rig.stretch = Number(stretchSlider.value)
  stretchValue.textContent = `${stretchSlider.value}%`
})

boneToggleBtn.addEventListener('click', () => {
  if (!currentPack) return
  setBoneEditMode(!boneEditMode)
})

boneAlignBtn.addEventListener('click', () => {
  if (!currentPack) return
  if (alignBonesToParts(currentPack)) showToast(tr('studio.bonesAligned'))
})

function previewCanvasPoint(event: PointerEvent): [number, number] {
  const rect = previewCanvas.getBoundingClientRect()
  return [event.clientX - rect.left, event.clientY - rect.top]
}

function endBoneDrag(): void {
  if (!boneDragId) return
  boneDragId = null
  updatePreviewCursor()
}

previewZoomOut.addEventListener('click', () => stepPreviewZoom(-1))
previewZoomIn.addEventListener('click', () => stepPreviewZoom(1))
previewZoomReset.addEventListener('click', () => resetPreviewZoom())

previewStage.addEventListener(
  'wheel',
  (event) => {
    if (!currentPack) return
    event.preventDefault()
    const rect = previewCanvas.getBoundingClientRect()
    const step = event.deltaMode === 1 ? 0.08 : 0.0015
    const factor = clamp(Math.exp(-event.deltaY * step), 0.8, 1.25)
    applyPreviewZoom(previewZoom * factor, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    })
  },
  { passive: false }
)

previewCanvas.addEventListener('dblclick', () => {
  if (previewZoom !== 1 || previewPan.x !== 0 || previewPan.y !== 0) resetPreviewZoom()
})

previewCanvas.addEventListener('pointerdown', (event) => {
  if (!currentPack) return
  if (event.button !== 0 && event.button !== 1) return
  if (boneEditMode && event.button === 0) {
    const hit = jointAt(previewCanvasPoint(event))
    if (hit) {
      event.preventDefault()
      boneDragId = hit
      boneHoverId = hit
      updatePreviewCursor()
      try {
        previewCanvas.setPointerCapture(event.pointerId)
      } catch {
        // Pointer capture is best-effort; window listeners still end the drag.
      }
      return
    }
  }
  if (event.button === 0 && previewZoom === 1) return
  event.preventDefault()
  previewPanDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    panX: previewPan.x,
    panY: previewPan.y
  }
  updatePreviewCursor()
  try {
    previewCanvas.setPointerCapture(event.pointerId)
  } catch {
    // Pointer capture is best-effort; window listeners still end the pan.
  }
})

previewCanvas.addEventListener('pointermove', (event) => {
  if (!currentPack) return
  if (previewPanDrag) {
    if (event.pointerId !== previewPanDrag.pointerId) return
    previewPan = clampPreviewPan(
      previewPanDrag.panX + event.clientX - previewPanDrag.startX,
      previewPanDrag.panY + event.clientY - previewPanDrag.startY
    )
    syncPreviewView()
    return
  }
  if (!boneEditMode) return
  const point = previewCanvasPoint(event)
  if (boneDragId) {
    const { scale, originX, originY } = previewView
    const worldX = Math.round(((point[0] - originX) / scale) * 10) / 10
    const worldY = Math.round(((point[1] - originY) / scale) * 10) / 10
    moveBoneWorld(currentPack, boneDragId, worldX, worldY)
    return
  }
  const hit = jointAt(point)
  if (hit !== boneHoverId) {
    boneHoverId = hit
    updatePreviewCursor()
  }
})

previewCanvas.addEventListener('pointerup', (event) => {
  endPreviewPan(event)
  endBoneDrag()
})
previewCanvas.addEventListener('pointercancel', (event) => {
  endPreviewPan(event)
  endBoneDrag()
})
previewCanvas.addEventListener('pointerleave', () => {
  if (boneDragId || previewPanDrag) return
  if (boneHoverId) {
    boneHoverId = null
    updatePreviewCursor()
  }
})
window.addEventListener('pointerup', (event) => {
  endPreviewPan(event)
  if (boneDragId) endBoneDrag()
})

randomBtn.addEventListener('click', () => {
  if (!currentPack) return
  currentPack = randomizePack(currentPack)
  updateReport()
  renderParts()
  previewStart = performance.now()
  showToast(tr('studio.toastShuffled'))
})

saveBtn.addEventListener('click', async () => {
  if (!currentPack) return
  const name = petName.value.trim()
  if (name) currentPack.name = name.slice(0, 24)
  saveBtn.disabled = true
  try {
    const result = await window.petApi.savePet(currentPack)
    if (!result.ok) {
      showToast(result.error ?? tr('studio.toastSaveFail'))
      return
    }
    const activated = await window.petApi.activatePet(currentPack.id)
    if (!activated.ok) {
      showToast(activated.error ?? tr('studio.toastSummonFail'))
      return
    }
    activeId = currentPack.id
    await refreshPetList()
    showToast(tr('studio.toastSaved'))
  } finally {
    saveBtn.disabled = false
  }
})

petName.addEventListener('input', () => {
  if (currentPack) currentPack.name = petName.value.slice(0, 24)
})

window.petApi.onSettingsChanged((settings) => applyLanguage(settings.language))
window.petApi.onOpenTutorial(() => openTutorial())
window.petApi.onPetsChanged(() => {
  void handlePetsChanged()
})

async function handlePetsChanged(): Promise<void> {
  await refreshPetList()
  if (currentPack && !savedPets.some((pet) => pet.id === currentPack?.id)) {
    const active = await window.petApi.getActivePet()
    if (active) {
      await setPack(active)
      renderPetList()
    } else {
      showUploadState()
    }
  }
}

async function init(): Promise<void> {
  try {
    const capabilities = await window.petApi.getCapabilities()
    engineMode = capabilities.backgroundRemoval === 'onnx' ? 'onnx' : 'heuristic'
  } catch {
    engineMode = 'fallback'
  }
  refreshEngineBadge()

  try {
    const settings = await window.petApi.getPetSettings()
    applyLanguage(settings.language)
  } catch {
    applyLanguage('zh')
  }

  clampLayoutPrefs()
  await refreshPetList()
  const active = await window.petApi.getActivePet()
  if (active) await setPack(active)
  else showUploadState()
}

void init()
