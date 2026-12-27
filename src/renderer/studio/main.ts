import type { PetPack, PetSummary } from '../../shared/types'
import { MAX_UPLOAD_BYTES, PART_LABELS } from '../../shared/constants'
import { buildPose } from '../shared/animation'
import { buildPetPackFromImage, randomizePack } from '../shared/imagePipeline'
import { drawRig, loadPartImages } from '../shared/rigRuntime'

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing element: ${id}`)
  return node as T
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
const previewCanvas = el<HTMLCanvasElement>('preview-canvas')
const previewState = el<HTMLSpanElement>('preview-state')
const previewNote = el<HTMLSpanElement>('preview-note')
const fitBadge = el<HTMLSpanElement>('fit-badge')
const fitScore = el<HTMLSpanElement>('fit-score')
const fitBarFill = el<HTMLDivElement>('fit-bar-fill')
const notesList = el<HTMLUListElement>('notes-list')
const abstractSlider = el<HTMLInputElement>('abstract-slider')
const abstractValue = el<HTMLSpanElement>('abstract-value')
const petName = el<HTMLInputElement>('pet-name')
const randomBtn = el<HTMLButtonElement>('random-btn')
const saveBtn = el<HTMLButtonElement>('save-btn')
const toast = el<HTMLDivElement>('toast')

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
let previewStart = performance.now()
let previewRaf = 0
let toastTimer: number | undefined

function showToast(text: string): void {
  toast.textContent = text
  toast.classList.remove('hidden')
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toast.classList.add('hidden'), 2800)
}

function setWorking(text: string): void {
  workingTitle.textContent = text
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
  currentPack = null
  currentImages.clear()
  activeId = null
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
    level === 'high' ? '适配良好' : level === 'mid' ? '勉强能缝' : '抽象预警'

  notesList.innerHTML = ''
  for (const note of currentPack.rig.notes.slice(0, 6)) {
    const item = document.createElement('li')
    item.textContent = note
    notesList.appendChild(item)
  }

  const abstract = Math.max(0, Math.min(100, Math.round(currentPack.rig.abstractLevel)))
  abstractSlider.value = String(abstract)
  abstractValue.textContent = `${abstract}%`
  previewState.textContent = abstract >= 70 ? 'abstract' : 'idle'
  previewNote.textContent =
    abstract >= 70
      ? '已放生，建议直接截图留证'
      : abstract >= 30
        ? '开始有点不对劲了'
        : '拖动滑块，看它逐渐失控'
}

function renderParts(): void {
  if (!currentPack) return
  partsGrid.innerHTML = ''
  partCount.textContent = `${currentPack.parts.length} 块`
  for (const part of currentPack.parts) {
    const card = document.createElement('div')
    card.className = 'part-card'

    const imageWrap = document.createElement('div')
    imageWrap.className = 'part-image'
    const image = document.createElement('img')
    image.src = part.dataUrl
    image.alt = PART_LABELS[part.label] ?? part.label
    imageWrap.appendChild(image)

    const label = document.createElement('div')
    label.className = 'part-label'
    label.textContent = PART_LABELS[part.label] ?? part.label

    const sub = document.createElement('div')
    sub.className = 'part-sub'
    sub.textContent = `${Math.round(part.width)} × ${Math.round(part.height)}`

    card.append(imageWrap, label, sub)
    partsGrid.appendChild(card)
  }
}

function renderPetList(): void {
  petCount.textContent = String(savedPets.length)
  petList.innerHTML = ''
  if (!savedPets.length) {
    const empty = document.createElement('div')
    empty.className = 'pet-empty'
    empty.textContent = '还没有保存的宠物。上传一张图，拆开它，然后保存到桌面。'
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
    thumb.textContent = (summary.name || '宠').slice(0, 1)

    const meta = document.createElement('div')
    meta.className = 'pet-meta'
    const name = document.createElement('div')
    name.className = 'pet-name'
    name.textContent = summary.name
    const sub = document.createElement('div')
    sub.className = 'pet-sub'
    sub.textContent = `适配 ${Math.round(summary.fitScore)}% · ${summary.partCount} 块`
    meta.append(name, sub)

    const remove = document.createElement('button')
    remove.className = 'pet-delete'
    remove.type = 'button'
    remove.title = '删除这只宠物'
    remove.setAttribute('aria-label', `删除 ${summary.name}`)
    remove.textContent = '×'
    remove.addEventListener('click', async (event) => {
      event.stopPropagation()
      await deleteSavedPet(summary)
    })

    const activate = async () => {
      const result = await window.petApi.activatePet(summary.id)
      if (!result.ok) {
        showToast(result.error ?? '切换失败')
        return
      }
      const pack = await window.petApi.getActivePet()
      if (pack) await setPack(pack)
      activeId = summary.id
      await refreshPetList()
      showToast('已召唤到桌面')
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
  const confirmed = window.confirm(`确定删除「${summary.name}」吗？这只会删除应用里的宠物，不会动你的原图。`)
  if (!confirmed) return
  const result = await window.petApi.deletePet(summary.id)
  if (!result.ok) {
    showToast(result.error ?? '删除失败')
    return
  }
  if (currentPack?.id === summary.id) {
    const active = await window.petApi.getActivePet()
    if (active) await setPack(active)
    else showUploadState()
  }
  await refreshPetList()
  showToast('已删除')
}

async function setPack(pack: PetPack): Promise<void> {
  currentPack = pack
  currentImages = await loadPartImages(pack)
  activeId = pack.id

  if (pack.sourceImageDataUrl) sourcePreview.src = pack.sourceImageDataUrl
  else sourcePreview.removeAttribute('src')
  petName.value = pack.name

  renderParts()
  updateReport()

  uploadCard.classList.add('hidden')
  workbench.classList.remove('hidden')
  changeImageBtn.classList.remove('hidden')
  viewMenuWrap.classList.remove('hidden')
  working.classList.add('hidden')
  previewStart = performance.now()
  startPreviewLoop()
}

function startPreviewLoop(): void {
  if (previewRaf) return
  previewRaf = requestAnimationFrame(previewFrame)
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
  const rect = previewStage.getBoundingClientRect()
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
  if (currentImages.size) {
    const time = (now - previewStart) / 1000
    const pose = buildPose(currentPack.rig, 'idle', time, currentPack.rig.abstractLevel)
    const scale = Math.min((cssW * 0.78) / 320, (cssH * 0.86) / 300)
    ctx.save()
    ctx.translate(cssW / 2, cssH * 0.95)
    ctx.scale(scale, scale)
    drawRig(ctx, currentPack, currentImages, pose)
    ctx.restore()
  }
  previewRaf = requestAnimationFrame(previewFrame)
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

async function handleFile(file: File): Promise<void> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp']
  if (!allowed.includes(file.type)) {
    showToast('只支持 PNG / JPG / WebP')
    return
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    showToast('图片超过 10MB，换一张小一点的')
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
    setWorking('正在本地去背...')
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

    setWorking('正在拆件、绑骨、准备抽象...')
    await new Promise((resolve) => window.setTimeout(resolve, 30))
    const pack = await buildPetPackFromImage(dataUrl, {
      mattedDataUrl,
      engine,
      name: file.name
    })
    await setPack(pack)
    showToast(engine === 'onnx' ? '拆完了，本地 ONNX 去背' : '拆完了，本地启发式去背')
  } catch (error) {
    if (previousPack) await setPack(previousPack)
    else showUploadState()
    showToast(error instanceof Error ? error.message : '处理失败')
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
  if (event.key === 'Escape') setViewMenuOpen(false)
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

randomBtn.addEventListener('click', () => {
  if (!currentPack) return
  currentPack = randomizePack(currentPack)
  updateReport()
  renderParts()
  previewStart = performance.now()
  showToast('已随机重组，适配度已放弃治疗')
})

saveBtn.addEventListener('click', async () => {
  if (!currentPack) return
  const name = petName.value.trim()
  if (name) currentPack.name = name.slice(0, 24)
  saveBtn.disabled = true
  try {
    const result = await window.petApi.savePet(currentPack)
    if (!result.ok) {
      showToast(result.error ?? '保存失败')
      return
    }
    const activated = await window.petApi.activatePet(currentPack.id)
    if (!activated.ok) {
      showToast(activated.error ?? '召唤失败')
      return
    }
    activeId = currentPack.id
    await refreshPetList()
    showToast('已保存并召唤到桌面')
  } finally {
    saveBtn.disabled = false
  }
})

petName.addEventListener('input', () => {
  if (currentPack) currentPack.name = petName.value.slice(0, 24)
})

async function init(): Promise<void> {
  try {
    const capabilities = await window.petApi.getCapabilities()
    engineBadge.textContent =
      capabilities.backgroundRemoval === 'onnx' ? '本地 ONNX · 离线' : '本地启发式 · 离线'
  } catch {
    engineBadge.textContent = '本地模式 · 离线'
  }

  await refreshPetList()
  const active = await window.petApi.getActivePet()
  if (active) await setPack(active)
  else showUploadState()
}

void init()
