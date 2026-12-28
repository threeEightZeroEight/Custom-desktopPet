import type { PartLabel, PetPack, PetPart, PetRig, RigBone, RigSlot } from '../../shared/types'
import { DESIGN_HEIGHT, DESIGN_WIDTH } from '../../shared/constants'
import type { Point } from './sliceGeometry'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface RawPart {
  label: PartLabel
  rect: Rect
  mask: Uint8Array
  area: number
  dataUrl?: string
}

export interface Analysis {
  parts: RawPart[]
  bbox: Rect
  fitScore: number
  notes: string[]
}

export interface BuildPackOptions {
  mattedDataUrl?: string
  engine: 'onnx' | 'heuristic'
  name?: string
}

const PART_BONE: Record<PartLabel, string> = {
  head: 'head',
  eyeL: 'head',
  eyeR: 'head',
  mouth: 'head',
  torso: 'torso',
  armL: 'armL',
  armR: 'armR',
  legL: 'legL',
  legR: 'legR',
  accessory: 'head'
}

const PART_Z: Record<PartLabel, number> = {
  legL: 10,
  legR: 11,
  torso: 20,
  armL: 30,
  armR: 31,
  head: 40,
  eyeL: 50,
  eyeR: 51,
  mouth: 52,
  accessory: 60
}

export function defaultBoneForLabel(label: PartLabel): string {
  return PART_BONE[label]
}

export interface SliceMapping {
  /** Design units per source pixel. */
  scale: number
  /** Opaque bounding box of the source image, in source pixels. */
  bbox: Rect
}

export interface DesignSlice {
  x: number
  y: number
  width: number
  height: number
  centerX: number
  centerY: number
}

/**
 * Computes how source pixels map onto rig design units. Matches the mapping
 * used when a pet pack is built from an image, so a manual slice lands where
 * it was cut.
 */
export function computeSliceMapping(imageData: ImageData): SliceMapping {
  const alpha = alphaMask(imageData)
  const bbox =
    bboxOf(alpha, imageData.width, imageData.height) ?? {
      x: 0,
      y: 0,
      width: imageData.width,
      height: imageData.height
    }
  const scale = Math.min(DESIGN_HEIGHT / bbox.height, DESIGN_WIDTH / bbox.width)
  return { scale, bbox }
}

export function mapSliceRect(rect: Rect, mapping: SliceMapping): DesignSlice {
  const { scale, bbox } = mapping
  const originX = bbox.x + bbox.width / 2
  const originY = bbox.y + bbox.height
  return {
    x: (rect.x - originX) * scale,
    y: (rect.y - originY) * scale,
    width: rect.width * scale,
    height: rect.height * scale,
    centerX: (rect.x + rect.width / 2 - originX) * scale,
    centerY: (rect.y + rect.height / 2 - originY) * scale
  }
}

export interface Size {
  width: number
  height: number
}

/**
 * Maps a slice drawn on any source image (matted cutout or original image) to
 * rig design units. Both images cover the same full frame but may have
 * different pixel sizes, so the rect is first scaled into cutout pixels and
 * then mapped with the pet's original cutout mapping.
 */
export function mapSliceRectFromSource(
  rect: Rect,
  sourceSize: Size,
  cutoutSize: Size,
  mapping: SliceMapping
): DesignSlice {
  const sx = cutoutSize.width / Math.max(1, sourceSize.width)
  const sy = cutoutSize.height / Math.max(1, sourceSize.height)
  return mapSliceRect(
    { x: rect.x * sx, y: rect.y * sy, width: rect.width * sx, height: rect.height * sy },
    mapping
  )
}

export function imageDataToDataUrl(imageData: ImageData): string {
  const canvas = document.createElement('canvas')
  canvas.width = imageData.width
  canvas.height = imageData.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')
  ctx.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}

/**
 * Crops raw RGBA pixels (alpha included) from image data into a PNG data URL.
 * When a polygon (in source pixel coordinates) is given, pixels outside the
 * outline are dropped so freeform slices keep only the traced region.
 */
export function cropImageDataToDataUrl(
  imageData: ImageData,
  rect: Rect,
  polygon?: Point[]
): string {
  const x = Math.max(0, Math.min(imageData.width - 1, Math.round(rect.x)))
  const y = Math.max(0, Math.min(imageData.height - 1, Math.round(rect.y)))
  const width = Math.max(1, Math.min(imageData.width - x, Math.round(rect.width)))
  const height = Math.max(1, Math.min(imageData.height - y, Math.round(rect.height)))
  if (!polygon || polygon.length < 3) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建切图画布')
    const out = ctx.createImageData(width, height)
    for (let row = 0; row < height; row++) {
      const sourceStart = ((y + row) * imageData.width + x) * 4
      const targetStart = row * width * 4
      out.data.set(imageData.data.subarray(sourceStart, sourceStart + width * 4), targetStart)
    }
    ctx.putImageData(out, 0, 0)
    return canvas.toDataURL('image/png')
  }
  const source = document.createElement('canvas')
  source.width = imageData.width
  source.height = imageData.height
  const sourceCtx = source.getContext('2d')
  if (!sourceCtx) throw new Error('无法创建切图画布')
  sourceCtx.putImageData(imageData, 0, 0)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建切图画布')
  ctx.beginPath()
  polygon.forEach((point, index) => {
    const px = point.x - x
    const py = point.y - y
    if (index === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  })
  ctx.closePath()
  ctx.clip()
  ctx.drawImage(source, x, y, width, height, 0, 0, width, height)
  return canvas.toDataURL('image/png')
}

export function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('图片加载失败'))
    image.src = dataUrl
  })
}

export function imageToDataUrl(image: HTMLImageElement, maxDim = 768): string {
  const scale = Math.min(1, maxDim / Math.max(image.naturalWidth, image.naturalHeight))
  const width = Math.max(1, Math.round(image.naturalWidth * scale))
  const height = Math.max(1, Math.round(image.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')
  ctx.drawImage(image, 0, 0, width, height)
  return canvas.toDataURL('image/png')
}

export async function imageDataFromSource(dataUrl: string, maxDim = 768): Promise<ImageData> {
  const image = await loadImageElement(dataUrl)
  const scale = Math.min(1, maxDim / Math.max(image.naturalWidth, image.naturalHeight))
  const width = Math.max(1, Math.round(image.naturalWidth * scale))
  const height = Math.max(1, Math.round(image.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('无法创建画布')
  ctx.drawImage(image, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height)
}

function colorDistance(data: Uint8ClampedArray, offset: number, mean: number[]): number {
  const dr = data[offset] - mean[0]
  const dg = data[offset + 1] - mean[1]
  const db = data[offset + 2] - mean[2]
  return Math.sqrt(dr * dr + dg * dg + db * db)
}

/**
 * Zero-dependency fallback for images with a simple, fairly uniform background.
 * Complex photos are left untouched and handled by the local ONNX model.
 */
export function removeBackgroundHeuristic(imageData: ImageData): ImageData {
  const { width, height, data } = imageData
  const out = new ImageData(new Uint8ClampedArray(data), width, height)
  const border: number[] = []

  for (let x = 0; x < width; x++) {
    border.push(x)
    border.push((height - 1) * width + x)
  }
  for (let y = 0; y < height; y++) {
    border.push(y * width)
    border.push(y * width + width - 1)
  }

  let transparentBorder = 0
  for (const index of border) {
    if (out.data[index * 4 + 3] < 250) transparentBorder += 1
  }
  if (transparentBorder / border.length > 0.15) return out

  let sumR = 0
  let sumG = 0
  let sumB = 0
  for (const index of border) {
    const offset = index * 4
    sumR += data[offset]
    sumG += data[offset + 1]
    sumB += data[offset + 2]
  }
  const mean = [sumR / border.length, sumG / border.length, sumB / border.length]

  let variance = 0
  for (const index of border) {
    const distance = colorDistance(data, index * 4, mean)
    variance += distance * distance
  }
  const std = Math.sqrt(variance / border.length)
  if (std > 42) return out

  const threshold = Math.max(28, Math.min(54, std * 1.8 + 22))
  const thresholdSq = threshold * threshold
  const visited = new Uint8Array(width * height)
  const queue = new Int32Array(width * height)
  let head = 0
  let tail = 0

  const tryPush = (index: number) => {
    if (visited[index]) return
    if (colorDistance(data, index * 4, mean) > threshold) return
    visited[index] = 1
    queue[tail++] = index
  }

  for (const index of border) tryPush(index)
  while (head < tail) {
    const index = queue[head++]
    const x = index % width
    const y = (index / width) | 0
    if (x > 0) tryPush(index - 1)
    if (x < width - 1) tryPush(index + 1)
    if (y > 0) tryPush(index - width)
    if (y < height - 1) tryPush(index + width)
  }

  if (tail / (width * height) < 0.02) return out
  for (let i = 0; i < tail; i++) out.data[queue[i] * 4 + 3] = 0
  return out
}

function alphaMask(imageData: ImageData, threshold = 24): Uint8Array {
  const { width, height, data } = imageData
  const mask = new Uint8Array(width * height)
  for (let i = 0; i < mask.length; i++) {
    if (data[i * 4 + 3] > threshold) mask[i] = 1
  }
  return mask
}

function countMask(mask: Uint8Array): number {
  let count = 0
  for (let i = 0; i < mask.length; i++) count += mask[i]
  return count
}

export function bboxOf(mask: Uint8Array, width: number, height: number): Rect | null {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < minX || maxY < minY) return null
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

function rowWidths(mask: Uint8Array, width: number, bbox: Rect): Int32Array {
  const widths = new Int32Array(bbox.height)
  for (let i = 0; i < bbox.height; i++) {
    const row = (bbox.y + i) * width
    let count = 0
    for (let x = bbox.x; x < bbox.x + bbox.width; x++) count += mask[row + x]
    widths[i] = count
  }
  return widths
}

/**
 * Finds a real narrowing of the silhouette (a valley where the row is no wider
 * than both sides) inside the given vertical range. Falls back to the supplied
 * fraction when the silhouette has no valley there.
 */
function findValleyRow(
  mask: Uint8Array,
  width: number,
  bbox: Rect,
  startFraction: number,
  endFraction: number,
  fallbackY: number
): number {
  const widths = rowWidths(mask, width, bbox)
  const rows = bbox.height
  const window = Math.max(2, Math.round(rows * 0.06))
  const start = Math.max(0, Math.floor(rows * startFraction))
  const end = Math.min(rows - 1, Math.ceil(rows * endFraction))
  let bestIndex = -1
  let bestWidth = Number.POSITIVE_INFINITY
  for (let i = start; i <= end; i++) {
    const current = widths[i]
    if (current <= 0) continue
    let leftSum = 0
    let leftCount = 0
    for (let j = Math.max(0, i - window); j < i; j++) {
      if (widths[j] > 0) {
        leftSum += widths[j]
        leftCount += 1
      }
    }
    let rightSum = 0
    let rightCount = 0
    for (let j = i + 1; j <= Math.min(rows - 1, i + window); j++) {
      if (widths[j] > 0) {
        rightSum += widths[j]
        rightCount += 1
      }
    }
    if (leftCount === 0 || rightCount === 0) continue
    if (current > leftSum / leftCount || current > rightSum / rightCount) continue
    if (current < bestWidth) {
      bestWidth = current
      bestIndex = i
    }
  }
  return bestIndex < 0 ? Math.round(fallbackY) : bbox.y + bestIndex
}

/** First row in the torso band where the silhouette reaches its full width (shoulders). */
function findShoulderRow(
  mask: Uint8Array,
  width: number,
  bbox: Rect,
  neckY: number,
  hipY: number
): number {
  const widths = rowWidths(mask, width, bbox)
  let maxWidth = 0
  for (let y = neckY; y < hipY; y++) {
    const row = y - bbox.y
    if (row >= 0 && row < widths.length) maxWidth = Math.max(maxWidth, widths[row])
  }
  if (maxWidth <= 0) return neckY
  const threshold = maxWidth * 0.82
  for (let y = neckY; y < hipY; y++) {
    const row = y - bbox.y
    if (row >= 0 && row < widths.length && widths[row] >= threshold) return y
  }
  return neckY
}

interface Component {
  area: number
  rect: Rect
  pixels: number[]
}

function connectedComponents(binary: Uint8Array, width: number, height: number): Component[] {
  const seen = new Uint8Array(width * height)
  const queue = new Int32Array(width * height)
  const components: Component[] = []
  for (let start = 0; start < binary.length; start++) {
    if (!binary[start] || seen[start]) continue
    let head = 0
    let tail = 0
    queue[tail++] = start
    seen[start] = 1
    const pixels: number[] = []
    let minX = width
    let minY = height
    let maxX = 0
    let maxY = 0
    while (head < tail) {
      const index = queue[head++]
      pixels.push(index)
      const x = index % width
      const y = (index / width) | 0
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          const next = ny * width + nx
          if (binary[next] && !seen[next]) {
            seen[next] = 1
            queue[tail++] = next
          }
        }
      }
    }
    components.push({
      area: pixels.length,
      rect: { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 },
      pixels
    })
  }
  return components
}

function makeRawPart(
  label: PartLabel,
  mask: Uint8Array,
  width: number,
  height: number
): RawPart | null {
  const rect = bboxOf(mask, width, height)
  if (!rect) return null
  const area = countMask(mask)
  if (area < 4) return null
  return { label, rect, mask, area }
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function sampleIndices(indices: number[], maxCount: number): number[] {
  if (indices.length <= maxCount) return indices
  const step = indices.length / maxCount
  const out: number[] = []
  for (let i = 0; i < maxCount; i++) out.push(indices[Math.floor(i * step)])
  return out
}

/** Fills enclosed holes of a component mask (e.g. an outlined eye with a light interior). */
function fillMaskHoles(mask: Uint8Array, rect: Rect, width: number): void {
  const local = new Uint8Array(rect.width * rect.height)
  const queue: number[] = []
  const tryPush = (lx: number, ly: number) => {
    if (lx < 0 || ly < 0 || lx >= rect.width || ly >= rect.height) return
    const localIndex = ly * rect.width + lx
    if (local[localIndex]) return
    const globalIndex = (rect.y + ly) * width + (rect.x + lx)
    if (mask[globalIndex]) return
    local[localIndex] = 1
    queue.push(localIndex)
  }
  for (let lx = 0; lx < rect.width; lx++) {
    tryPush(lx, 0)
    tryPush(lx, rect.height - 1)
  }
  for (let ly = 0; ly < rect.height; ly++) {
    tryPush(0, ly)
    tryPush(rect.width - 1, ly)
  }
  for (let head = 0; head < queue.length; head++) {
    const localIndex = queue[head]
    const lx = localIndex % rect.width
    const ly = (localIndex / rect.width) | 0
    tryPush(lx - 1, ly)
    tryPush(lx + 1, ly)
    tryPush(lx, ly - 1)
    tryPush(lx, ly + 1)
  }
  for (let ly = 0; ly < rect.height; ly++) {
    for (let lx = 0; lx < rect.width; lx++) {
      const localIndex = ly * rect.width + lx
      if (local[localIndex]) continue
      const globalIndex = (rect.y + ly) * width + (rect.x + lx)
      mask[globalIndex] = 1
    }
  }
}

function componentMask(component: Component, width: number, height: number): Uint8Array {
  const mask = new Uint8Array(width * height)
  for (const index of component.pixels) mask[index] = 1
  fillMaskHoles(mask, component.rect, width)
  return mask
}

function mouthScore(component: Component, centerX: number, headRect: Rect): number {
  const { rect } = component
  const cx = rect.x + rect.width / 2
  const cy = rect.y + rect.height / 2
  const yBonus = (cy - headRect.y) / headRect.height
  return component.area - Math.abs(cx - centerX) * 2 + yBonus * 20
}

function detectFacialParts(
  headMask: Uint8Array,
  headRect: Rect,
  imageData: ImageData
): { eyeL?: RawPart; eyeR?: RawPart; mouth?: RawPart; notes: string[] } {
  const { width, height, data } = imageData
  const notes: string[] = []
  const headArea = countMask(headMask)
  if (headArea < 30) return { notes }

  // Reference colour: median of the face core (central, slightly lower part of
  // the head). Usually skin or the flat face fill, even when hair dominates.
  const coreIndices: number[] = []
  const coreX0 = Math.floor(headRect.x + headRect.width * 0.2)
  const coreX1 = Math.ceil(headRect.x + headRect.width * 0.8)
  const coreY0 = Math.floor(headRect.y + headRect.height * 0.3)
  const coreY1 = Math.ceil(headRect.y + headRect.height * 0.85)
  for (let y = coreY0; y < coreY1; y++) {
    for (let x = coreX0; x < coreX1; x++) {
      const index = y * width + x
      if (headMask[index]) coreIndices.push(index)
    }
  }
  let samples = coreIndices
  if (samples.length < 24) {
    samples = []
    for (let y = headRect.y; y < headRect.y + headRect.height; y++) {
      for (let x = headRect.x; x < headRect.x + headRect.width; x++) {
        const index = y * width + x
        if (headMask[index]) samples.push(index)
      }
    }
  }
  if (samples.length < 12) return { notes }
  const picked = sampleIndices(samples, 12000)
  const reds: number[] = []
  const greens: number[] = []
  const blues: number[] = []
  for (const index of picked) {
    const offset = index * 4
    reds.push(data[offset])
    greens.push(data[offset + 1])
    blues.push(data[offset + 2])
  }
  const reference = [medianOf(reds), medianOf(greens), medianOf(blues)]
  const distances = picked.map((index) => colorDistance(data, index * 4, reference))
  const spread = medianOf(distances)
  const threshold = Math.max(40, Math.min(110, spread * 2.6 + 26))

  const candidate = new Uint8Array(width * height)
  for (let y = headRect.y; y < headRect.y + headRect.height; y++) {
    for (let x = headRect.x; x < headRect.x + headRect.width; x++) {
      const index = y * width + x
      if (!headMask[index]) continue
      if (colorDistance(data, index * 4, reference) > threshold) candidate[index] = 1
    }
  }

  const components = connectedComponents(candidate, width, height).filter((component) => {
    const { rect } = component
    return (
      component.area >= Math.max(3, headArea * 0.0006) &&
      component.area <= headArea * 0.12 &&
      rect.width <= headRect.width * 0.55 &&
      rect.height <= headRect.height * 0.6 &&
      rect.x > headRect.x &&
      rect.x + rect.width < headRect.x + headRect.width
    )
  })

  const centerX = headRect.x + headRect.width / 2
  const eyeZone = components
    .filter((component) => {
      const cy = component.rect.y + component.rect.height / 2
      return cy >= headRect.y + headRect.height * 0.08 && cy <= headRect.y + headRect.height * 0.68
    })
    .sort((a, b) => b.area - a.area)

  let eyePair: [Component, Component] | null = null
  let bestScore = 0
  for (let i = 0; i < eyeZone.length; i++) {
    for (let j = i + 1; j < eyeZone.length; j++) {
      const a = eyeZone[i]
      const b = eyeZone[j]
      const ax = a.rect.x + a.rect.width / 2
      const bx = b.rect.x + b.rect.width / 2
      const ay = a.rect.y + a.rect.height / 2
      const by = b.rect.y + b.rect.height / 2
      const oppositeSides = (ax < centerX && bx > centerX) || (bx < centerX && ax > centerX)
      if (!oppositeSides) continue
      if (Math.abs(ay - by) > headRect.height * 0.16) continue
      const ratio = a.area / b.area
      if (ratio < 0.35 || ratio > 2.85) continue
      const symmetry = Math.abs((ax + bx) / 2 - centerX)
      if (symmetry > headRect.width * 0.22) continue
      const sizeSimilarity = Math.min(a.area, b.area) / Math.max(a.area, b.area)
      const score =
        Math.min(a.area, b.area) * 2 +
        sizeSimilarity * 50 -
        Math.abs(ay - by) * 2.5 -
        symmetry * 1.5
      if (score > bestScore) {
        bestScore = score
        eyePair = [a, b]
      }
    }
  }

  const masks = new Map<Component, Uint8Array>()
  const maskFor = (component: Component): Uint8Array => {
    let mask = masks.get(component)
    if (!mask) {
      mask = componentMask(component, width, height)
      masks.set(component, mask)
    }
    return mask
  }

  const selected: Component[] = []
  let eyeL: RawPart | undefined
  let eyeR: RawPart | undefined
  if (eyePair) {
    const sorted = [...eyePair].sort(
      (a, b) => a.rect.x + a.rect.width / 2 - (b.rect.x + b.rect.width / 2)
    )
    selected.push(sorted[0], sorted[1])
    eyeL = makeRawPart('eyeL', maskFor(sorted[0]), width, height) ?? undefined
    eyeR = makeRawPart('eyeR', maskFor(sorted[1]), width, height) ?? undefined
  } else if (eyeZone.length === 1) {
    const only = eyeZone[0]
    selected.push(only)
    const isLeft = only.rect.x + only.rect.width / 2 < centerX
    const part = makeRawPart(isLeft ? 'eyeL' : 'eyeR', maskFor(only), width, height)
    if (part) {
      if (isLeft) eyeL = part
      else eyeR = part
      notes.push('只找到一只眼睛，另一只可能请假了')
    }
  }

  const eyeBottom = eyePair
    ? Math.max(
        eyePair[0].rect.y + eyePair[0].rect.height,
        eyePair[1].rect.y + eyePair[1].rect.height
      )
    : headRect.y + headRect.height * 0.35
  const mouthCandidates = components
    .filter((component) => {
      if (selected.includes(component)) return false
      const { rect } = component
      const cx = rect.x + rect.width / 2
      const cy = rect.y + rect.height / 2
      return (
        cy > eyeBottom + headRect.height * 0.03 &&
        cy > headRect.y + headRect.height * 0.45 &&
        cy < headRect.y + headRect.height * 0.97 &&
        Math.abs(cx - centerX) < headRect.width * 0.3 &&
        rect.width >= rect.height * 0.55 &&
        rect.width <= headRect.width * 0.6
      )
    })
    .sort((a, b) => mouthScore(b, centerX, headRect) - mouthScore(a, centerX, headRect))

  let mouth: RawPart | undefined
  if (mouthCandidates.length) {
    const chosen = mouthCandidates[0]
    selected.push(chosen)
    mouth = makeRawPart('mouth', maskFor(chosen), width, height) ?? undefined
  }

  // Remove eyes/mouth pixels from the head cutout so the features can blink and
  // move independently without a duplicate face underneath.
  for (const component of selected) {
    const mask = maskFor(component)
    const { rect } = component
    for (let y = rect.y; y < rect.y + rect.height; y++) {
      for (let x = rect.x; x < rect.x + rect.width; x++) {
        const index = y * width + x
        if (mask[index]) headMask[index] = 0
      }
    }
  }

  return { eyeL, eyeR, mouth, notes }
}

interface BandSplit {
  torso: Uint8Array
  armL: Uint8Array
  armR: Uint8Array
  notes: string[]
}

function splitTorsoBand(
  alpha: Uint8Array,
  width: number,
  height: number,
  bbox: Rect,
  neckY: number,
  hipY: number
): BandSplit {
  const size = width * height
  const torso = new Uint8Array(size)
  const armL = new Uint8Array(size)
  const armR = new Uint8Array(size)
  const notes: string[] = []
  const bandMask = new Uint8Array(size)
  let bandArea = 0
  for (let y = neckY; y < hipY; y++) {
    for (let x = bbox.x; x < bbox.x + bbox.width; x++) {
      const index = y * width + x
      if (alpha[index]) {
        bandMask[index] = 1
        bandArea += 1
      }
    }
  }
  if (bandArea === 0) return { torso, armL, armR, notes }

  const centerOf = (component: Component) => component.rect.x + component.rect.width / 2
  const roleMask = (role: 'torso' | 'armL' | 'armR') =>
    role === 'torso' ? torso : role === 'armL' ? armL : armR
  const paint = (component: Component, mask: Uint8Array) => {
    for (const index of component.pixels) mask[index] = 1
  }

  const assign = (significant: Component[], all: Component[]) => {
    const sorted = [...significant].sort((a, b) => centerOf(a) - centerOf(b))
    let torsoMain: Component | undefined
    let armLMain: Component | undefined
    let armRMain: Component | undefined
    if (sorted.length === 1) {
      torsoMain = sorted[0]
    } else if (sorted.length === 2) {
      torsoMain = sorted[0].area >= sorted[1].area ? sorted[0] : sorted[1]
      const other = torsoMain === sorted[0] ? sorted[1] : sorted[0]
      if (centerOf(other) < centerOf(torsoMain)) armLMain = other
      else armRMain = other
    } else {
      armLMain = sorted[0]
      armRMain = sorted[sorted.length - 1]
      const middle = sorted.slice(1, -1)
      torsoMain = middle.reduce((best, item) => (item.area > best.area ? item : best), middle[0])
    }
    const roleOf = new Map<Component, 'torso' | 'armL' | 'armR'>()
    if (torsoMain) roleOf.set(torsoMain, 'torso')
    if (armLMain) roleOf.set(armLMain, 'armL')
    if (armRMain) roleOf.set(armRMain, 'armR')
    const mains = [...roleOf.keys()]
    for (const component of all) {
      if (roleOf.has(component)) continue
      const cx = centerOf(component)
      let bestRole: 'torso' | 'armL' | 'armR' = 'torso'
      let bestDistance = Number.POSITIVE_INFINITY
      for (const main of mains) {
        const distance = Math.abs(cx - centerOf(main))
        if (distance < bestDistance) {
          bestDistance = distance
          bestRole = roleOf.get(main) ?? 'torso'
        }
      }
      roleOf.set(component, bestRole)
    }
    for (const [component, role] of roleOf) paint(component, roleMask(role))
  }

  const full = connectedComponents(bandMask, width, height).filter(
    (component) => component.area >= 4
  )
  const significant = full.filter((component) => component.area >= bandArea * 0.03)
  if (significant.length >= 2) {
    assign(significant, full)
    return { torso, armL, armR, notes }
  }

  // One connected blob: the arms may only be attached at the shoulders.
  const shoulderY = findShoulderRow(alpha, width, bbox, neckY, hipY)
  const upperSignificant: Component[] = []
  if (shoulderY > neckY) {
    const upperMask = new Uint8Array(size)
    const lowerMask = new Uint8Array(size)
    for (let y = neckY; y < hipY; y++) {
      for (let x = bbox.x; x < bbox.x + bbox.width; x++) {
        const index = y * width + x
        if (!alpha[index]) continue
        if (y < shoulderY) upperMask[index] = 1
        else lowerMask[index] = 1
      }
    }
    // Only sizeable blobs above the shoulders belong to the torso; stray
    // matting fringe around the arms is ignored.
    const upperFull = connectedComponents(upperMask, width, height).filter(
      (component) => component.area >= 4
    )
    for (const component of upperFull) {
      if (component.area >= bandArea * 0.02) upperSignificant.push(component)
    }
    const lowerFull = connectedComponents(lowerMask, width, height).filter(
      (component) => component.area >= 4
    )
    const lowerSignificant = lowerFull.filter((component) => component.area >= bandArea * 0.03)
    if (lowerSignificant.length >= 2) {
      for (const component of upperSignificant) paint(component, torso)
      assign(lowerSignificant, lowerFull)
      notes.push('手臂和身体连在一起，按轮廓估算切分')
      return { torso, armL, armR, notes }
    }
  }

  const widths = rowWidths(alpha, width, bbox)
  let minWidth = Number.POSITIVE_INFINITY
  let maxWidth = 0
  for (let y = neckY; y < hipY; y++) {
    const row = y - bbox.y
    if (row < 0 || row >= widths.length) continue
    const w = widths[row]
    if (w <= 0) continue
    minWidth = Math.min(minWidth, w)
    maxWidth = Math.max(maxWidth, w)
  }
  if (maxWidth > 0 && maxWidth / Math.max(1, minWidth) >= 1.35) {
    const leftArmX = bbox.x + bbox.width * 0.22
    const rightArmX = bbox.x + bbox.width * 0.78
    for (const component of upperSignificant) paint(component, torso)
    for (let y = shoulderY; y < hipY; y++) {
      for (let x = bbox.x; x < bbox.x + bbox.width; x++) {
        const index = y * width + x
        if (!alpha[index]) continue
        if (x < leftArmX) armL[index] = 1
        else if (x >= rightArmX) armR[index] = 1
        else torso[index] = 1
      }
    }
    notes.push('手臂和身体连在一起，按轮廓估算切分')
    return { torso, armL, armR, notes }
  }

  for (let y = neckY; y < hipY; y++) {
    for (let x = bbox.x; x < bbox.x + bbox.width; x++) {
      const index = y * width + x
      if (alpha[index]) torso[index] = 1
    }
  }
  return { torso, armL, armR, notes }
}

function splitLegs(
  alpha: Uint8Array,
  width: number,
  height: number,
  bbox: Rect,
  hipY: number
): { legL: Uint8Array; legR: Uint8Array; notes: string[] } {
  const size = width * height
  const legL = new Uint8Array(size)
  const legR = new Uint8Array(size)
  const notes: string[] = []
  const legMask = new Uint8Array(size)
  let legArea = 0
  const bottom = bbox.y + bbox.height
  for (let y = hipY; y < bottom; y++) {
    for (let x = bbox.x; x < bbox.x + bbox.width; x++) {
      const index = y * width + x
      if (alpha[index]) {
        legMask[index] = 1
        legArea += 1
      }
    }
  }
  if (legArea === 0) return { legL, legR, notes }

  const centerX = bbox.x + bbox.width / 2
  const full = connectedComponents(legMask, width, height).filter(
    (component) => component.area >= 4
  )
  const significant = full.filter((component) => component.area >= legArea * 0.05)
  if (significant.length >= 2) {
    const sorted = [...significant].sort(
      (a, b) => a.rect.x + a.rect.width / 2 - (b.rect.x + b.rect.width / 2)
    )
    const leftMain = sorted[0]
    const rightMain = sorted[sorted.length - 1]
    const leftCx = leftMain.rect.x + leftMain.rect.width / 2
    const rightCx = rightMain.rect.x + rightMain.rect.width / 2
    for (const component of full) {
      const cx = component.rect.x + component.rect.width / 2
      const target = Math.abs(cx - leftCx) <= Math.abs(cx - rightCx) ? legL : legR
      for (const index of component.pixels) target[index] = 1
    }
    for (let y = hipY; y < bottom; y++) {
      for (let x = bbox.x; x < bbox.x + bbox.width; x++) {
        const index = y * width + x
        if (!legMask[index] || legL[index] || legR[index]) continue
        if (x < centerX) legL[index] = 1
        else legR[index] = 1
      }
    }
    return { legL, legR, notes }
  }

  for (let y = hipY; y < bottom; y++) {
    for (let x = bbox.x; x < bbox.x + bbox.width; x++) {
      const index = y * width + x
      if (!alpha[index]) continue
      if (x < centerX) legL[index] = 1
      else legR[index] = 1
    }
  }
  notes.push('腿连在一起，按中线估算切分')
  return { legL, legR, notes }
}

export function analyzeImageData(imageData: ImageData): Analysis {
  const { width, height } = imageData
  const alpha = alphaMask(imageData)
  const bbox = bboxOf(alpha, width, height)
  if (!bbox) throw new Error('没有检测到主体，换一张背景简单一点的图试试')
  if (bbox.width < 24 || bbox.height < 24) throw new Error('主体太小了，至少需要 24×24 像素')

  const totalArea = countMask(alpha)
  const size = width * height
  const neckY = findValleyRow(alpha, width, bbox, 0.16, 0.5, bbox.y + bbox.height * 0.34)
  const hipY = Math.max(
    neckY + 2,
    findValleyRow(alpha, width, bbox, 0.5, 0.84, bbox.y + bbox.height * 0.68)
  )

  const headMask = new Uint8Array(size)
  for (let y = bbox.y; y < neckY; y++) {
    for (let x = bbox.x; x < bbox.x + bbox.width; x++) {
      const index = y * width + x
      if (alpha[index]) headMask[index] = 1
    }
  }

  const headRect = bboxOf(headMask, width, height)
  const facial = headRect
    ? detectFacialParts(headMask, headRect, imageData)
    : { notes: [] as string[] }
  const band = splitTorsoBand(alpha, width, height, bbox, neckY, hipY)
  const legs = splitLegs(alpha, width, height, bbox, hipY)

  const parts: RawPart[] = []
  const add = (part: RawPart | null) => {
    if (part) parts.push(part)
  }
  add(makeRawPart('head', headMask, width, height))
  add(makeRawPart('torso', band.torso, width, height))
  add(makeRawPart('armL', band.armL, width, height))
  add(makeRawPart('armR', band.armR, width, height))
  add(makeRawPart('legL', legs.legL, width, height))
  add(makeRawPart('legR', legs.legR, width, height))
  add(facial.eyeL ?? null)
  add(facial.eyeR ?? null)
  add(facial.mouth ?? null)

  if (!parts.some((part) => part.label === 'head' || part.label === 'torso')) {
    throw new Error('拆件失败：没有找到可用的身体部件')
  }

  const labels = new Set(parts.map((part) => part.label))
  const notes = [...facial.notes, ...band.notes, ...legs.notes]
  let score = 100
  if (band.notes.length) score -= 4
  if (legs.notes.length) score -= 4

  if (!labels.has('eyeL') || !labels.has('eyeR')) {
    score -= 12
    if (!facial.notes.some((note) => note.includes('一只眼睛'))) notes.push('没找到成对的眼睛')
  }
  if (!labels.has('mouth')) {
    score -= 8
    notes.push('嘴巴离家出走了')
  }
  if (!labels.has('armL') || !labels.has('armR')) {
    score -= 8
    notes.push('手臂数量不太对')
  }
  if (!labels.has('legL') || !labels.has('legR')) {
    score -= 8
    notes.push('腿脚不太完整')
  }

  const headPart = parts.find((part) => part.label === 'head')
  const torsoPart = parts.find((part) => part.label === 'torso')
  if (headPart) {
    const headRatio = headPart.area / totalArea
    if (headRatio > 0.55) {
      score -= 15
      notes.push('头比身体还抢镜')
    }
    if (headPart.rect.height < bbox.height * 0.16) {
      score -= 10
      notes.push('头有点迷你')
    }
  }
  if (torsoPart && torsoPart.area / totalArea < 0.08) {
    score -= 10
    notes.push('躯干瘦得像纸片')
  }
  const aspect = bbox.width / bbox.height
  if (aspect > 1.75) {
    score -= 10
    notes.push('身材非常横向')
  }
  if (aspect < 0.34) {
    score -= 10
    notes.push('身材非常纵向')
  }

  score = Math.max(5, Math.min(100, score))
  if (score >= 90 && notes.length === 0) notes.push('部件齐全，适配度高得有点不真实')
  if (score < 60) notes.push('适配度偏低，建议直接开启抽象模式')

  return { parts, bbox, fitScore: score, notes }
}

export function cropPartToDataUrl(
  imageData: ImageData,
  part: RawPart
): string {
  const { width, height, data } = imageData
  const { rect, mask } = part
  const canvas = document.createElement('canvas')
  canvas.width = rect.width
  canvas.height = rect.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建拆件画布')
  const out = ctx.createImageData(rect.width, rect.height)
  for (let y = 0; y < rect.height; y++) {
    for (let x = 0; x < rect.width; x++) {
      const sourceIndex = (rect.y + y) * width + (rect.x + x)
      if (!mask[sourceIndex]) continue
      const sourceOffset = sourceIndex * 4
      const targetOffset = (y * rect.width + x) * 4
      out.data[targetOffset] = data[sourceOffset]
      out.data[targetOffset + 1] = data[sourceOffset + 1]
      out.data[targetOffset + 2] = data[sourceOffset + 2]
      out.data[targetOffset + 3] = data[sourceOffset + 3]
    }
  }
  ctx.putImageData(out, 0, 0)
  return canvas.toDataURL('image/png')
}

export function buildRigFromParts(
  parts: PetPart[],
  rawParts: RawPart[],
  bbox: Rect,
  fitScore: number,
  notes: string[]
): PetRig {
  const scale = Math.min(DESIGN_HEIGHT / bbox.height, DESIGN_WIDTH / bbox.width)
  const mapX = (x: number) => (x - (bbox.x + bbox.width / 2)) * scale
  const mapY = (y: number) => (y - (bbox.y + bbox.height)) * scale

  const rawByLabel = new Map(rawParts.map((part) => [part.label, part]))
  const designRect = (label: PartLabel): Rect | null => {
    const raw = rawByLabel.get(label)
    if (!raw) return null
    return {
      x: mapX(raw.rect.x),
      y: mapY(raw.rect.y),
      width: raw.rect.width * scale,
      height: raw.rect.height * scale
    }
  }
  const centerOf = (label: PartLabel): [number, number] | null => {
    const rect = designRect(label)
    return rect ? [rect.x + rect.width / 2, rect.y + rect.height / 2] : null
  }

  const headRect = designRect('head')
  const torsoRect = designRect('torso')
  const armLRect = designRect('armL')
  const armRRect = designRect('armR')
  const legLRect = designRect('legL')
  const legRRect = designRect('legR')

  const torsoBottom = torsoRect ? torsoRect.y + torsoRect.height : mapY(bbox.y + bbox.height * 0.68)
  const torsoCenterX = torsoRect ? torsoRect.x + torsoRect.width / 2 : 0
  const torsoCenterY = torsoRect
    ? torsoRect.y + torsoRect.height / 2
    : torsoBottom - DESIGN_HEIGHT * 0.1
  const torsoTop = torsoRect
    ? torsoRect.y
    : headRect
      ? headRect.y + headRect.height
      : torsoBottom - DESIGN_HEIGHT * 0.2
  const torsoLeft = torsoRect ? torsoRect.x : -DESIGN_WIDTH * 0.22
  const torsoRight = torsoRect ? torsoRect.x + torsoRect.width : DESIGN_WIDTH * 0.22

  const headJoint = headRect
    ? {
        x: headRect.x + headRect.width / 2,
        y: headRect.y + headRect.height - Math.min(6, headRect.height * 0.06)
      }
    : { x: torsoCenterX, y: mapY(bbox.y + bbox.height * 0.34) }

  // Arms hinge from the inner edge where they meet the torso, at whichever end
  // of the arm sits closer to the torso centre (hanging arms at the top, arms
  // held up at the bottom).
  const armJoint = (rect: Rect | null, side: 'L' | 'R'): { x: number; y: number } | null => {
    if (!rect) return null
    const innerX = side === 'L' ? rect.x + rect.width : rect.x
    const top = rect.y
    const bottom = rect.y + rect.height
    const inset = Math.min(6, rect.height * 0.08)
    if (Math.abs(top - torsoCenterY) <= Math.abs(bottom - torsoCenterY)) {
      return { x: innerX, y: top + inset }
    }
    return { x: innerX, y: bottom - inset }
  }
  const armLJoint = armJoint(armLRect, 'L') ?? { x: torsoLeft, y: torsoTop }
  const armRJoint = armJoint(armRRect, 'R') ?? { x: torsoRight, y: torsoTop }

  const legJoint = (rect: Rect | null, side: 'L' | 'R'): { x: number; y: number } =>
    rect
      ? { x: rect.x + rect.width / 2, y: rect.y + Math.min(4, rect.height * 0.04) }
      : {
          x: side === 'L' ? -DESIGN_WIDTH * 0.11 : DESIGN_WIDTH * 0.11,
          y: torsoBottom
        }
  const legLJoint = legJoint(legLRect, 'L')
  const legRJoint = legJoint(legRRect, 'R')

  const world: Record<string, { x: number; y: number; parent: string | null }> = {
    root: { x: 0, y: 0, parent: null },
    torso: { x: torsoCenterX, y: torsoBottom, parent: 'root' },
    head: { x: headJoint.x, y: headJoint.y, parent: 'torso' },
    armL: { x: armLJoint.x, y: armLJoint.y, parent: 'torso' },
    armR: { x: armRJoint.x, y: armRJoint.y, parent: 'torso' },
    legL: { x: legLJoint.x, y: legLJoint.y, parent: 'root' },
    legR: { x: legRJoint.x, y: legRJoint.y, parent: 'root' }
  }
  const order = ['root', 'torso', 'head', 'armL', 'armR', 'legL', 'legR']
  const bones: RigBone[] = order.map((id) => {
    const node = world[id]
    const parent = node.parent ? world[node.parent] : { x: 0, y: 0 }
    return { id, parent: node.parent, x: node.x - parent.x, y: node.y - parent.y }
  })

  const slots: RigSlot[] = []
  for (const part of parts) {
    const center = centerOf(part.label)
    if (!center) continue
    const boneName = PART_BONE[part.label]
    const boneWorld = world[boneName]
    slots.push({
      id: `slot-${part.label}`,
      bone: boneName,
      partId: part.id,
      x: center[0] - boneWorld.x,
      y: center[1] - boneWorld.y,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      z: PART_Z[part.label]
    })
  }

  return {
    version: 1,
    width: DESIGN_WIDTH,
    height: DESIGN_HEIGHT,
    bones,
    slots,
    fitScore,
    abstractLevel: fitScore < 60 ? 55 : 12,
    stretch: 100,
    notes
  }
}

export async function buildPetPackFromImage(
  dataUrl: string,
  options: BuildPackOptions
): Promise<PetPack> {
  const sourceImage = await loadImageElement(dataUrl)
  const processedData = options.mattedDataUrl
    ? await imageDataFromSource(options.mattedDataUrl)
    : removeBackgroundHeuristic(await imageDataFromSource(dataUrl))

  const analysis = analyzeImageData(processedData)
  const rawParts = analysis.parts.map((part) => ({
    ...part,
    dataUrl: cropPartToDataUrl(processedData, part)
  }))

  const scale = Math.min(
    DESIGN_HEIGHT / analysis.bbox.height,
    DESIGN_WIDTH / analysis.bbox.width
  )
  const parts: PetPart[] = rawParts
    .filter((part): part is RawPart & { dataUrl: string } => Boolean(part.dataUrl))
    .map((part) => ({
      id: `part-${part.label}`,
      label: part.label,
      dataUrl: part.dataUrl,
      width: part.rect.width * scale,
      height: part.rect.height * scale
    }))

  const notes = [
    options.engine === 'onnx' ? '本地去背：U2Netp ONNX' : '本地去背：启发式',
    ...analysis.notes
  ]
  const rig = buildRigFromParts(parts, rawParts, analysis.bbox, analysis.fitScore, notes)

  const sourceDataUrl = imageToDataUrl(sourceImage, 1024)
  const id = `pet-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  const name = (options.name ?? '未命名宠物').replace(/\.[^.]+$/, '').slice(0, 24) || '未命名宠物'

  return {
    id,
    name,
    createdAt: new Date().toISOString(),
    sourceImageDataUrl: sourceDataUrl,
    mattedImageDataUrl: imageDataToDataUrl(processedData),
    parts,
    rig
  }
}

export function randomizePack(pack: PetPack): PetPack {
  const rig = JSON.parse(JSON.stringify(pack.rig)) as PetRig
  const boneNames = ['head', 'torso', 'armL', 'armR', 'legL', 'legR']
  for (const slot of rig.slots) {
    if (Math.random() < 0.78) {
      slot.bone = boneNames[Math.floor(Math.random() * boneNames.length)]
      slot.x += (Math.random() - 0.5) * 70
      slot.y += (Math.random() - 0.5) * 70
      slot.rotation = (slot.rotation ?? 0) + (Math.random() - 0.5) * 1.3
      slot.scaleX = (slot.scaleX ?? 1) * (0.7 + Math.random() * 0.8)
      slot.scaleY = (slot.scaleY ?? 1) * (0.7 + Math.random() * 0.8)
      slot.z = 10 + Math.floor(Math.random() * 50)
    }
  }
  rig.abstractLevel = 80
  rig.fitScore = Math.max(5, rig.fitScore - 35)
  rig.notes = [...rig.notes.slice(0, 2), '已随机重组：兽医看了都沉默']
  return { ...pack, rig }
}

function drawPartDataUrl(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void
): string {
  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建默认宠物画布')
  ctx.scale(scale, scale)
  draw(ctx, width, height)
  return canvas.toDataURL('image/png')
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, radius)
  ctx.fill()
}

export function createDefaultPack(): PetPack {
  const INK = '#0b0b0b'
  const PAPER = '#fbfaf5'

  const headData = drawPartDataUrl(150, 120, (ctx, w, h) => {
    // 方块耳朵
    ctx.fillStyle = INK
    roundedRect(ctx, 16, 2, 30, 36, 4)
    roundedRect(ctx, w - 46, 2, 30, 36, 4)
    // 方形脸
    ctx.fillStyle = PAPER
    roundedRect(ctx, 8, 20, w - 16, h - 28, 10)
    ctx.strokeStyle = INK
    ctx.lineWidth = 7
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.roundRect(8, 20, w - 16, h - 28, 10)
    ctx.stroke()
    // 头顶小方块
    ctx.fillStyle = INK
    roundedRect(ctx, w / 2 - 8, 5, 16, 16, 3)
  })

  const eyeData = drawPartDataUrl(26, 30, (ctx, w, h) => {
    ctx.fillStyle = INK
    roundedRect(ctx, 3, 2, w - 6, h - 4, 5)
    ctx.fillStyle = PAPER
    roundedRect(ctx, 7, 6, 6, 7, 1)
  })

  const mouthData = drawPartDataUrl(44, 18, (ctx) => {
    ctx.strokeStyle = INK
    ctx.lineWidth = 4.5
    ctx.lineJoin = 'miter'
    ctx.lineCap = 'butt'
    ctx.beginPath()
    ctx.moveTo(5, 4)
    ctx.lineTo(14, 12)
    ctx.lineTo(22, 5)
    ctx.lineTo(30, 12)
    ctx.lineTo(39, 4)
    ctx.stroke()
  })

  const torsoData = drawPartDataUrl(132, 130, (ctx, w, h) => {
    ctx.fillStyle = PAPER
    roundedRect(ctx, 6, 6, w - 12, h - 12, 10)
    ctx.strokeStyle = INK
    ctx.lineWidth = 7
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.roundRect(6, 6, w - 12, h - 12, 10)
    ctx.stroke()
    // 胸前黑色方块核心
    ctx.fillStyle = INK
    roundedRect(ctx, w / 2 - 20, 40, 40, 40, 5)
    ctx.fillStyle = PAPER
    roundedRect(ctx, w / 2 - 7, 53, 14, 14, 2)
    // 腰带
    ctx.fillStyle = INK
    roundedRect(ctx, 14, 100, w - 28, 12, 2)
  })

  const armData = drawPartDataUrl(34, 104, (ctx, w) => {
    ctx.fillStyle = PAPER
    roundedRect(ctx, 5, 4, w - 10, 76, 6)
    ctx.strokeStyle = INK
    ctx.lineWidth = 6
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.roundRect(5, 4, w - 10, 76, 6)
    ctx.stroke()
    ctx.fillStyle = INK
    roundedRect(ctx, 4, 78, w - 8, 22, 6)
  })

  const legData = drawPartDataUrl(46, 70, (ctx, w) => {
    ctx.fillStyle = PAPER
    roundedRect(ctx, 8, 4, w - 16, 46, 6)
    ctx.strokeStyle = INK
    ctx.lineWidth = 6
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.roundRect(8, 4, w - 16, 46, 6)
    ctx.stroke()
    ctx.fillStyle = INK
    roundedRect(ctx, 4, 42, w - 8, 24, 6)
  })

  const parts: PetPart[] = [
    { id: 'part-torso', label: 'torso', dataUrl: torsoData, width: 132, height: 130 },
    { id: 'part-head', label: 'head', dataUrl: headData, width: 150, height: 120 },
    { id: 'part-armL', label: 'armL', dataUrl: armData, width: 34, height: 104 },
    { id: 'part-armR', label: 'armR', dataUrl: armData, width: 34, height: 104 },
    { id: 'part-legL', label: 'legL', dataUrl: legData, width: 46, height: 70 },
    { id: 'part-legR', label: 'legR', dataUrl: legData, width: 46, height: 70 },
    { id: 'part-eyeL', label: 'eyeL', dataUrl: eyeData, width: 26, height: 30 },
    { id: 'part-eyeR', label: 'eyeR', dataUrl: eyeData, width: 26, height: 30 },
    { id: 'part-mouth', label: 'mouth', dataUrl: mouthData, width: 44, height: 18 }
  ]

  const bones: RigBone[] = [
    { id: 'root', parent: null, x: 0, y: 0 },
    { id: 'torso', parent: 'root', x: 0, y: -65 },
    { id: 'head', parent: 'torso', x: 0, y: -97 },
    { id: 'armL', parent: 'torso', x: -66, y: -107 },
    { id: 'armR', parent: 'torso', x: 66, y: -107 },
    { id: 'legL', parent: 'root', x: -32, y: -70 },
    { id: 'legR', parent: 'root', x: 32, y: -70 }
  ]

  const slots: RigSlot[] = [
    { id: 'slot-torso', bone: 'torso', partId: 'part-torso', x: 0, y: -65, z: 20 },
    { id: 'slot-head', bone: 'head', partId: 'part-head', x: 0, y: -54, z: 40 },
    { id: 'slot-armL', bone: 'armL', partId: 'part-armL', x: -14, y: 46, z: 30 },
    { id: 'slot-armR', bone: 'armR', partId: 'part-armR', x: 14, y: 46, z: 31 },
    { id: 'slot-legL', bone: 'legL', partId: 'part-legL', x: -2, y: 32, z: 10 },
    { id: 'slot-legR', bone: 'legR', partId: 'part-legR', x: 2, y: 32, z: 11 },
    { id: 'slot-eyeL', bone: 'head', partId: 'part-eyeL', x: -30, y: 6, z: 50 },
    { id: 'slot-eyeR', bone: 'head', partId: 'part-eyeR', x: 30, y: 6, z: 51 },
    { id: 'slot-mouth', bone: 'head', partId: 'part-mouth', x: 0, y: 34, z: 52 }
  ]

  return {
    id: 'builtin-default',
    name: '方块人 0 号',
    createdAt: new Date().toISOString(),
    parts,
    rig: {
      version: 1,
      width: DESIGN_WIDTH,
      height: DESIGN_HEIGHT,
      bones,
      slots,
      fitScore: 100,
      abstractLevel: 0,
      stretch: 100,
      notes: ['内置示例宠物，上传一张图可以替换它']
    }
  }
}
