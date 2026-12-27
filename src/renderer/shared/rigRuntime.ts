import type { PetPack } from '../../shared/types'
import { IDENTITY, multiply, rotation, scaling, translation, type Mat, type Pose } from './rigMath'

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

export function computeBoneMatrices(pack: PetPack, pose: Pose): Map<string, Mat> {
  const matrices = new Map<string, Mat>()
  const boneById = new Map(pack.rig.bones.map((bone) => [bone.id, bone]))
  const resolving = new Set<string>()

  const resolve = (id: string): Mat => {
    const cached = matrices.get(id)
    if (cached) return cached
    const bone = boneById.get(id)
    if (!bone || resolving.has(id)) return IDENTITY
    resolving.add(id)
    const p = pose.bones[id] ?? {}
    const local = multiply(
      translation(bone.x + (p.dx ?? 0), bone.y + (p.dy ?? 0)),
      multiply(rotation((bone.restRotation ?? 0) + (p.rot ?? 0)), scaling(p.sx ?? 1, p.sy ?? 1))
    )
    const parent = bone.parent ? resolve(bone.parent) : IDENTITY
    const world = multiply(parent, local)
    matrices.set(id, world)
    resolving.delete(id)
    return world
  }

  for (const bone of pack.rig.bones) resolve(bone.id)
  return matrices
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

  for (const slot of slots) {
    const image = images.get(slot.partId)
    const part = partById.get(slot.partId)
    if (!image || !part) continue
    const boneMatrix = boneMatrices.get(slot.bone) ?? IDENTITY
    const p = pose.slots[slot.id] ?? {}
    const sx = (slot.scaleX ?? 1) * (slot.flipX ? -1 : 1) * (p.sx ?? 1)
    const sy = (slot.scaleY ?? 1) * (slot.flipY ? -1 : 1) * (p.sy ?? 1)
    const slotMatrix = multiply(
      boneMatrix,
      multiply(
        translation(slot.x + (p.dx ?? 0), slot.y + (p.dy ?? 0)),
        multiply(rotation((slot.rotation ?? 0) + (p.rot ?? 0)), scaling(sx, sy))
      )
    )
    ctx.save()
    ctx.transform(
      slotMatrix[0],
      slotMatrix[1],
      slotMatrix[2],
      slotMatrix[3],
      slotMatrix[4],
      slotMatrix[5]
    )
    ctx.drawImage(image, -part.width / 2, -part.height / 2, part.width, part.height)
    ctx.restore()
  }
}
