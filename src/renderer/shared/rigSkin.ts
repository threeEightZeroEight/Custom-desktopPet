import type { PetPack, PetRig, RigSlot } from '../../shared/types'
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

/** Default stretch amount (0 - 100) used for rigs saved before the field existed. */
export const DEFAULT_STRETCH = 100

export function clampStretch(value: number | undefined): number {
  if (value === undefined || Number.isNaN(value)) return DEFAULT_STRETCH
  return Math.max(0, Math.min(100, value))
}

export function invertMat(m: Mat): Mat | null {
  const det = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(det) < 1e-9) return null
  const inv = 1 / det
  return [
    m[3] * inv,
    -m[1] * inv,
    -m[2] * inv,
    m[0] * inv,
    (m[2] * m[5] - m[3] * m[4]) * inv,
    (m[1] * m[4] - m[0] * m[5]) * inv
  ]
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

function slotRestMatrix(boneMatrix: Mat, slot: RigSlot): Mat {
  const sx = (slot.scaleX ?? 1) * (slot.flipX ? -1 : 1)
  const sy = (slot.scaleY ?? 1) * (slot.flipY ? -1 : 1)
  return multiply(
    boneMatrix,
    multiply(
      translation(slot.x, slot.y),
      multiply(rotation(slot.rotation ?? 0), scaling(sx, sy))
    )
  )
}

function slotPoseMatrix(boneMatrix: Mat, slot: RigSlot, p: Pose['slots'][string]): Mat {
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

/**
 * One neighbour a slot is glued to. `fromRest` maps rest-pose world points to
 * where that neighbour currently puts them, so vertices near `joint` can follow
 * the neighbour while the rest of the part keeps moving with its own bone.
 */
export interface SkinInfluence {
  fromRest: Mat
  /** Joint position in rest-pose rig coordinates. */
  joint: [number, number]
  /** Falloff radius in rig units; vertices farther away are not affected. */
  radius: number
}

export interface SkinSlot {
  slotId: string
  partId: string
  bone: string
  /** Maps rest-pose world coordinates to posed world coordinates for this slot. */
  ownFromRest: Mat
  /** Maps slot-local image coordinates (origin at the image centre) to rest-pose world. */
  restMatrix: Mat
  /** Rigid posed slot matrix, used when the part does not deform. */
  poseMatrix: Mat
  influences: SkinInfluence[]
  /**
   * Secondary slots on a bone (eyes, mouth, extra slices) do not blend their
   * own transform with the parent - that would water down blinking and their
   * own offsets. Instead they ride along with the primary part's deformation
   * field, so they stay glued to the surface they sit on.
   */
  rideOn?: SkinSlot
}

function buildSkinSlot(
  slot: RigSlot,
  boneRest: Mat,
  bonePose: Mat,
  p: Pose['slots'][string]
): SkinSlot {
  const restMatrix = slotRestMatrix(boneRest, slot)
  const poseMatrix = slotPoseMatrix(bonePose, slot, p)
  const inverse = invertMat(restMatrix) ?? IDENTITY
  return {
    slotId: slot.id,
    partId: slot.partId,
    bone: slot.bone,
    ownFromRest: multiply(poseMatrix, inverse),
    restMatrix,
    poseMatrix,
    influences: []
  }
}

/**
 * Works out which slots are glued to which neighbours and how far their joint
 * stretch reaches. Only the largest slot on each bone (the "primary" part) is
 * skinned; face parts and extra slices stay rigid on their bone.
 */
export function computeSkinSlots(pack: PetPack, pose: Pose): Map<string, SkinSlot> {
  const rig: PetRig = pack.rig
  const boneRest = computeBoneMatrices(pack, { bones: {}, slots: {} })
  const bonePose = computeBoneMatrices(pack, pose)
  const partById = new Map(pack.parts.map((part) => [part.id, part]))

  const skins = new Map<string, SkinSlot>()
  const primaryByBone = new Map<string, SkinSlot>()
  const primaryArea = new Map<string, number>()

  for (const slot of rig.slots) {
    const boneRestMatrix = boneRest.get(slot.bone) ?? IDENTITY
    const bonePoseMatrix = bonePose.get(slot.bone) ?? IDENTITY
    const skin = buildSkinSlot(slot, boneRestMatrix, bonePoseMatrix, pose.slots[slot.id] ?? {})
    skins.set(slot.id, skin)

    const part = partById.get(slot.partId)
    const area = part ? part.width * part.height : 0
    const best = primaryArea.get(slot.bone) ?? -1
    if (area > best) {
      primaryArea.set(slot.bone, area)
      primaryByBone.set(slot.bone, skin)
    }
  }

  const stretch = clampStretch(rig.stretch) / 100
  if (stretch <= 0) return skins

  const boneById = new Map(rig.bones.map((bone) => [bone.id, bone]))
  for (const [boneId, skin] of primaryByBone) {
    const part = partById.get(skin.partId)
    if (!part) continue

    let parentBone = boneById.get(boneId)?.parent ?? null
    let neighbor: SkinSlot | undefined
    while (parentBone) {
      const candidate = primaryByBone.get(parentBone)
      if (candidate && candidate.slotId !== skin.slotId) {
        neighbor = candidate
        break
      }
      parentBone = boneById.get(parentBone)?.parent ?? null
    }
    // Legs hang off the root bone, which has no part of its own; glue them to
    // the torso instead so the hips stay connected when the torso sways.
    if (!neighbor && boneId !== 'torso') {
      const torso = primaryByBone.get('torso')
      if (torso && torso.slotId !== skin.slotId) neighbor = torso
    }
    if (!neighbor) continue

    const boneRestMatrix = boneRest.get(boneId) ?? IDENTITY
    const joint: [number, number] = [boneRestMatrix[4], boneRestMatrix[5]]
    const reach = Math.max(part.width, part.height)
    skin.influences.push({
      fromRest: neighbor.ownFromRest,
      joint,
      radius: reach * 0.95 * stretch
    })
  }

  // Everything else on the same bone rides on that bone's primary part.
  for (const skin of skins.values()) {
    const primary = primaryByBone.get(skin.bone)
    if (!primary || primary.slotId === skin.slotId) continue
    if (primary.influences.length > 0) skin.rideOn = primary
  }

  return skins
}

interface LinearDecomp {
  theta: number
  sx: number
  sy: number
}

/**
 * Splits the linear part of an affine matrix into rotation + diagonal scale.
 * Blending rotations as angles around the joint (instead of blending matrix
 * entries) keeps limbs from shrinking when a joint bends a long way.
 */
function decomposeLinear(m: Mat): LinearDecomp {
  const theta = Math.atan2(m[1], m[0])
  const sx = Math.hypot(m[0], m[1])
  const sy = -m[2] * Math.sin(theta) + m[3] * Math.cos(theta)
  return { theta, sx, sy }
}

/**
 * Posed position of a rest-world point under this slot's skinning field.
 * Vertices near a joint follow the neighbouring part, the rest follows the
 * slot's own transform. Each layer is expressed as a rotation about the joint
 * plus an anchor point, and those are blended, so the cutout stretches and
 * bends around the joint like a rubber sheet instead of collapsing.
 */
export function skinRestPoint(skin: SkinSlot, rx: number, ry: number): [number, number] {
  const layers: Array<{ matrix: Mat; weight: number }> = []
  let total = 0
  for (const influence of skin.influences) {
    if (influence.radius <= 1e-6) continue
    const distance = Math.hypot(rx - influence.joint[0], ry - influence.joint[1])
    let t = 1 - distance / influence.radius
    if (t <= 0) continue
    if (t > 1) t = 1
    const weight = t * t * (3 - 2 * t)
    if (weight <= 0) continue
    layers.push({ matrix: influence.fromRest, weight })
    total += weight
  }

  if (total <= 0) return applyMat(skin.ownFromRest, rx, ry)
  if (total > 1) {
    for (const layer of layers) layer.weight /= total
    total = 1
  }
  layers.unshift({ matrix: skin.ownFromRest, weight: 1 - total })

  // Use the (weighted) joint as the pivot every layer rotates around.
  let jx = 0
  let jy = 0
  let jointWeight = 0
  for (const influence of skin.influences) {
    if (influence.radius <= 1e-6) continue
    const distance = Math.hypot(rx - influence.joint[0], ry - influence.joint[1])
    const t = Math.min(1, 1 - distance / influence.radius)
    if (t <= 0) continue
    const weight = t * t * (3 - 2 * t)
    if (weight <= 0) continue
    jx += influence.joint[0] * weight
    jy += influence.joint[1] * weight
    jointWeight += weight
  }
  if (jointWeight <= 0) return applyMat(skin.ownFromRest, rx, ry)
  jx /= jointWeight
  jy /= jointWeight

  let anchorX = 0
  let anchorY = 0
  let sx = 0
  let sy = 0
  const reference = decomposeLinear(layers[0].matrix)
  let c = 0
  let s = 0
  for (const layer of layers) {
    if (layer.weight <= 0) continue
    const anchor = applyMat(layer.matrix, jx, jy)
    anchorX += anchor[0] * layer.weight
    anchorY += anchor[1] * layer.weight
    const decomp = decomposeLinear(layer.matrix)
    let half = decomp.theta / 2
    let lc = Math.cos(half)
    let ls = Math.sin(half)
    // q and -q are the same rotation; keep every layer in the same hemisphere
    // so the blended angle takes the shortest path.
    if (lc * Math.cos(reference.theta / 2) + ls * Math.sin(reference.theta / 2) < 0) {
      lc = -lc
      ls = -ls
    }
    c += lc * layer.weight
    s += ls * layer.weight
    sx += decomp.sx * layer.weight
    sy += decomp.sy * layer.weight
  }

  const norm = Math.hypot(c, s)
  if (norm < 1e-6) return applyMat(skin.ownFromRest, rx, ry)
  c /= norm
  s /= norm
  const cos = c * c - s * s
  const sin = 2 * s * c
  const ox = (rx - jx) * sx
  const oy = (ry - jy) * sy
  return [anchorX + cos * ox - sin * oy, anchorY + sin * ox + cos * oy]
}

/** Posed position of a slot-local image point. */
export function skinPoint(skin: SkinSlot, localX: number, localY: number): [number, number] {
  const r = applyMat(skin.restMatrix, localX, localY)
  if (skin.rideOn) {
    const own = applyMat(skin.ownFromRest, r[0], r[1])
    const posed = skinRestPoint(skin.rideOn, r[0], r[1])
    const rigid = applyMat(skin.rideOn.ownFromRest, r[0], r[1])
    return [own[0] + posed[0] - rigid[0], own[1] + posed[1] - rigid[1]]
  }
  return skinRestPoint(skin, r[0], r[1])
}

/** Local image coordinates of the joint of a skin slot, handy for tests and tools. */
export function jointLocalPoint(skin: SkinSlot, joint: [number, number]): [number, number] | null {
  const inverse = invertMat(skin.restMatrix)
  if (!inverse) return null
  return applyMat(inverse, joint[0], joint[1])
}
