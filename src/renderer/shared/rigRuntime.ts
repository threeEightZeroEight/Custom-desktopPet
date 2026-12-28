import type { PetPack, PetPart, RigSlot } from '../../shared/types'
import {
  IDENTITY,
  applyMat,
  multiply,
  rotation,
  scaling,
  translation,
  type Mat,
  type Pose
} from './rigMath'
import {
  clampStretch,
  computeBoneMatrices,
  computeSkinSlots,
  skinPoint,
  type SkinSlot
} from './rigSkin'

export { computeBoneMatrices } from './rigSkin'

export async function loadPartImages(pack: PetPack): Promise<Map<string, HTMLImageElement>> {
  const images = new Map<string, HTMLImageElement>()
  await Promise.all(
    pack.parts.map(
      (part) =>
        new Promise<void>((resolve) => {
          const image = new Image()
          image.onload = () => {
            images.set(part.id, image)
            resolve()
          }
          image.onerror = () => resolve()
          image.src = part.dataUrl
        })
    )
  )
  return images
}

function slotMatrix(
  boneMatrix: Mat,
  slot: RigSlot,
  p: Pose['slots'][string]
): Mat {
  const sx = (slot.scaleX ?? 1) * (slot.flipX ? -1 : 1) * (p.sx ?? 1)
  const sy = (slot.scaleY ?? 1) * (slot.flipY ? -1 : 1) * (p.sy ?? 1)
  return multiply(
    boneMatrix,
    multiply(
      translation(slot.x + (p.dx ?? 0), slot.y + (p.dy ?? 0)),
      multiply(rotation((slot.rotation ?? 0) + (p.rot ?? 0)), scaling(sx, sy))
    )
  )
}

interface MeshPoint {
  x: number
  y: number
  sx: number
  sy: number
}

function drawMeshTriangle(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  a: MeshPoint,
  b: MeshPoint,
  c: MeshPoint
): void {
  const cx = (a.x + b.x + c.x) / 3
  const cy = (a.y + b.y + c.y) / 3
  const expand = (x: number, y: number): [number, number] => {
    const dx = x - cx
    const dy = y - cy
    const len = Math.hypot(dx, dy) || 1
    const k = 1 + 0.35 / len
    return [cx + dx * k, cy + dy * k]
  }
  const d0 = expand(a.x, a.y)
  const d1 = expand(b.x, b.y)
  const d2 = expand(c.x, c.y)

  const x0 = b.sx - a.sx
  const y0 = b.sy - a.sy
  const x1 = c.sx - a.sx
  const y1 = c.sy - a.sy
  const det = x0 * y1 - x1 * y0
  if (Math.abs(det) < 1e-6) return
  const ux = d1[0] - d0[0]
  const uy = d1[1] - d0[1]
  const vx = d2[0] - d0[0]
  const vy = d2[1] - d0[1]
  const m0 = (ux * y1 - vx * y0) / det
  const m2 = (vx * x0 - ux * x1) / det
  const m1 = (uy * y1 - vy * y0) / det
  const m3 = (vy * x0 - uy * x1) / det
  const m4 = d0[0] - m0 * a.sx - m2 * a.sy
  const m5 = d0[1] - m1 * a.sx - m3 * a.sy

  ctx.save()
  ctx.beginPath()
  ctx.moveTo(d0[0], d0[1])
  ctx.lineTo(d1[0], d1[1])
  ctx.lineTo(d2[0], d2[1])
  ctx.closePath()
  ctx.clip()
  ctx.transform(m0, m1, m2, m3, m4, m5)
  ctx.drawImage(image, 0, 0)
  ctx.restore()
}

function drawSkinnedSlot(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  part: PetPart,
  skin: SkinSlot
): void {
  const imgW = image.naturalWidth || image.width
  const imgH = image.naturalHeight || image.height
  if (!imgW || !imgH) return

  const cols = Math.max(2, Math.min(8, Math.ceil(part.width / 24)))
  const rows = Math.max(2, Math.min(10, Math.ceil(part.height / 24)))
  const points: MeshPoint[] = []
  let maxDeviation = 0
  for (let j = 0; j <= rows; j++) {
    const v = j / rows
    for (let i = 0; i <= cols; i++) {
      const u = i / cols
      const localX = (u - 0.5) * part.width
      const localY = (v - 0.5) * part.height
      const [x, y] = skinPoint(skin, localX, localY)
      const rest = applyMat(skin.restMatrix, localX, localY)
      const rigid = applyMat(skin.ownFromRest, rest[0], rest[1])
      maxDeviation = Math.max(maxDeviation, Math.hypot(x - rigid[0], y - rigid[1]))
      points.push({ x, y, sx: u * imgW, sy: v * imgH })
    }
  }

  if (maxDeviation < 0.05) {
    ctx.save()
    ctx.transform(
      skin.poseMatrix[0],
      skin.poseMatrix[1],
      skin.poseMatrix[2],
      skin.poseMatrix[3],
      skin.poseMatrix[4],
      skin.poseMatrix[5]
    )
    ctx.drawImage(image, -part.width / 2, -part.height / 2, part.width, part.height)
    ctx.restore()
    return
  }

  const at = (i: number, j: number): MeshPoint => points[j * (cols + 1) + i]
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      drawMeshTriangle(ctx, image, at(i, j), at(i + 1, j), at(i, j + 1))
      drawMeshTriangle(ctx, image, at(i + 1, j), at(i + 1, j + 1), at(i, j + 1))
    }
  }
}

/**
 * Draws the rig in local coordinates where the root is at (0, 0) and the pet
 * faces right. The caller is responsible for translating/scaling/flipping.
 */
export function drawRig(
  ctx: CanvasRenderingContext2D,
  pack: PetPack,
  images: Map<string, HTMLImageElement>,
  pose: Pose
): void {
  const boneMatrices = computeBoneMatrices(pack, pose)
  const partById = new Map(pack.parts.map((part) => [part.id, part]))
  const slots = [...pack.rig.slots].sort((a, b) => a.z - b.z)
  const stretch = clampStretch(pack.rig.stretch)
  const skins = stretch > 0 ? computeSkinSlots(pack, pose) : null

  for (const slot of slots) {
    const image = images.get(slot.partId)
    const part = partById.get(slot.partId)
    if (!image || !part) continue
    const boneMatrix = boneMatrices.get(slot.bone) ?? IDENTITY
    const p = pose.slots[slot.id] ?? {}
    const skin = skins?.get(slot.id)
    if (skin && skin.influences.length > 0) {
      drawSkinnedSlot(ctx, image, part, skin)
      continue
    }
    const matrix = slotMatrix(boneMatrix, slot, p)
    ctx.save()
    ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5])
    ctx.drawImage(image, -part.width / 2, -part.height / 2, part.width, part.height)
    ctx.restore()
  }
}
