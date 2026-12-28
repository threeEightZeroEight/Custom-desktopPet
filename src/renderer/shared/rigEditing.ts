import type { PartLabel, PetPack, PetPart, PetRig, RigBone, RigSlot } from '../../shared/types'

export const EDITABLE_PART_LABELS: PartLabel[] = [
  'head',
  'eyeL',
  'eyeR',
  'mouth',
  'torso',
  'armL',
  'armR',
  'legL',
  'legR',
  'accessory'
]

export type SlotMove = 'front' | 'forward' | 'backward' | 'back'

/** Slots in draw order: lowest z first, ties keep their array order. */
export function orderedSlots(rig: PetRig): RigSlot[] {
  return rig.slots
    .map((slot, index) => ({ slot, index }))
    .sort((a, b) => a.slot.z - b.slot.z || a.index - b.index)
    .map((entry) => entry.slot)
}

/** Sorts rig.slots into draw order and renumbers z as 10, 20, 30... */
export function normalizeSlotOrder(rig: PetRig): void {
  const ordered = orderedSlots(rig)
  rig.slots = ordered
  ordered.forEach((slot, index) => {
    slot.z = (index + 1) * 10
  })
}

export function slotLayerIndex(rig: PetRig, slotId: string): number {
  const ordered = orderedSlots(rig)
  const index = ordered.findIndex((slot) => slot.id === slotId)
  return index < 0 ? 0 : index + 1
}

export function moveSlot(rig: PetRig, slotId: string, move: SlotMove): boolean {
  const ordered = orderedSlots(rig)
  const index = ordered.findIndex((slot) => slot.id === slotId)
  if (index < 0) return false
  let target = index
  if (move === 'front') target = ordered.length - 1
  else if (move === 'back') target = 0
  else if (move === 'forward') target = Math.min(ordered.length - 1, index + 1)
  else target = Math.max(0, index - 1)
  if (target === index) return false
  const [slot] = ordered.splice(index, 1)
  ordered.splice(target, 0, slot)
  rig.slots = ordered
  ordered.forEach((item, position) => {
    item.z = (position + 1) * 10
  })
  return true
}

/** World rest positions of every bone, following parent chains. */
export function boneWorldPositions(bones: RigBone[]): Map<string, { x: number; y: number }> {
  const byId = new Map(bones.map((bone) => [bone.id, bone]))
  const worlds = new Map<string, { x: number; y: number }>()
  const resolve = (id: string, guard: Set<string>): { x: number; y: number } => {
    const cached = worlds.get(id)
    if (cached) return cached
    const bone = byId.get(id)
    if (!bone || guard.has(id)) return { x: 0, y: 0 }
    guard.add(id)
    const parent = bone.parent ? resolve(bone.parent, guard) : { x: 0, y: 0 }
    const world = { x: parent.x + bone.x, y: parent.y + bone.y }
    worlds.set(id, world)
    return world
  }
  for (const bone of bones) resolve(bone.id, new Set<string>())
  return worlds
}

/** Rebinds a slot while keeping the part where it is in the rest pose. */
export function setSlotBone(rig: PetRig, slotId: string, boneId: string): boolean {
  const slot = rig.slots.find((item) => item.id === slotId)
  if (!slot || slot.bone === boneId) return false
  if (!rig.bones.some((bone) => bone.id === boneId)) return false
  const worlds = boneWorldPositions(rig.bones)
  const from = worlds.get(slot.bone) ?? { x: 0, y: 0 }
  const to = worlds.get(boneId) ?? { x: 0, y: 0 }
  slot.x += from.x - to.x
  slot.y += from.y - to.y
  slot.bone = boneId
  return true
}

export function resetSlotTransform(slot: RigSlot): void {
  slot.rotation = 0
  slot.scaleX = 1
  slot.scaleY = 1
  slot.flipX = false
  slot.flipY = false
}

export function renamePart(pack: PetPack, partId: string, name: string): void {
  const part = pack.parts.find((item) => item.id === partId)
  if (!part) return
  const trimmed = name.trim().slice(0, 16)
  if (trimmed) part.name = trimmed
  else delete part.name
}

export function relabelPart(pack: PetPack, partId: string, label: PartLabel): boolean {
  const part = pack.parts.find((item) => item.id === partId)
  if (!part || part.label === label) return false
  part.label = label
  return true
}

export function replacePartImage(
  pack: PetPack,
  partId: string,
  image: { dataUrl: string; width: number; height: number }
): boolean {
  const part = pack.parts.find((item) => item.id === partId)
  if (!part) return false
  part.dataUrl = image.dataUrl
  part.width = image.width
  part.height = image.height
  return true
}

/**
 * Moves a part so its image centre lands on the given rig design position.
 * Bone binding, rotation, scale, flip and layer order stay untouched.
 */
export function repositionPart(
  pack: PetPack,
  partId: string,
  centerX: number,
  centerY: number
): boolean {
  const slot = pack.rig.slots.find((item) => item.partId === partId)
  if (!slot) return false
  const world = boneWorldPositions(pack.rig.bones).get(slot.bone) ?? { x: 0, y: 0 }
  slot.x = centerX - world.x
  slot.y = centerY - world.y
  return true
}

export function removePart(pack: PetPack, partId: string): boolean {
  if (pack.parts.length <= 1) return false
  const before = pack.parts.length
  pack.parts = pack.parts.filter((part) => part.id !== partId)
  if (pack.parts.length === before) return false
  pack.rig.slots = pack.rig.slots.filter((slot) => slot.partId !== partId)
  normalizeSlotOrder(pack.rig)
  return true
}

export interface SlicePartInput {
  label: PartLabel
  bone: string
  name?: string
  dataUrl: string
  width: number
  height: number
  /** Center of the sliced region in rig design units. */
  centerX: number
  centerY: number
  /** Unique seed used to build the part and slot ids. */
  idSeed: string
}

export function addPartFromSlice(
  pack: PetPack,
  input: SlicePartInput
): { part: PetPart; slot: RigSlot } {
  const base = `slice-${input.idSeed}`
  const partId = `part-${base}`
  const slotId = `slot-${base}`
  const part: PetPart = {
    id: partId,
    label: input.label,
    dataUrl: input.dataUrl,
    width: input.width,
    height: input.height
  }
  if (input.name) part.name = input.name
  const worlds = boneWorldPositions(pack.rig.bones)
  const world = worlds.get(input.bone) ?? { x: 0, y: 0 }
  const maxZ = pack.rig.slots.reduce((max, slot) => Math.max(max, slot.z), 0)
  const slot: RigSlot = {
    id: slotId,
    bone: input.bone,
    partId,
    x: input.centerX - world.x,
    y: input.centerY - world.y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    z: maxZ + 10
  }
  pack.parts.push(part)
  pack.rig.slots.push(slot)
  return { part, slot }
}

/**
 * Moves a bone's rest pivot to a world position while keeping every part image
 * and every child bone where they are in the rest pose. Only the rotation
 * centre changes, so the pet looks identical until an animation rotates it.
 */
export function moveBoneWorld(
  pack: PetPack,
  boneId: string,
  worldX: number,
  worldY: number
): boolean {
  if (boneId === 'root') return false
  const bone = pack.rig.bones.find((item) => item.id === boneId)
  if (!bone) return false
  const worlds = boneWorldPositions(pack.rig.bones)
  const old = worlds.get(boneId)
  if (!old) return false
  const dx = worldX - old.x
  const dy = worldY - old.y
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return true
  const parent = bone.parent ? worlds.get(bone.parent) ?? { x: 0, y: 0 } : { x: 0, y: 0 }
  bone.x = worldX - parent.x
  bone.y = worldY - parent.y
  for (const child of pack.rig.bones) {
    if (child.parent !== boneId) continue
    child.x -= dx
    child.y -= dy
  }
  for (const slot of pack.rig.slots) {
    if (slot.bone !== boneId) continue
    slot.x -= dx
    slot.y -= dy
  }
  return true
}

interface PartBounds {
  cx: number
  cy: number
  w: number
  h: number
}

/**
 * Recomputes every joint from where the part images currently are: shoulders
 * at the inner edge of each arm, hips at the top of each leg, neck at the
 * bottom of the head and torso pivot at the bottom of the torso. Rest-pose
 * images stay exactly where they are.
 */
export function alignBonesToParts(pack: PetPack): boolean {
  const worlds = boneWorldPositions(pack.rig.bones)
  const partById = new Map(pack.parts.map((part) => [part.id, part]))
  const boundsByBone = new Map<string, PartBounds>()

  for (const slot of pack.rig.slots) {
    const part = partById.get(slot.partId)
    if (!part) continue
    const w = Math.abs(part.width * (slot.scaleX ?? 1))
    const h = Math.abs(part.height * (slot.scaleY ?? 1))
    if (w <= 0 || h <= 0) continue
    const world = worlds.get(slot.bone) ?? { x: 0, y: 0 }
    const bounds: PartBounds = { cx: world.x + slot.x, cy: world.y + slot.y, w, h }
    const current = boundsByBone.get(slot.bone)
    if (!current || bounds.w * bounds.h > current.w * current.h) {
      boundsByBone.set(slot.bone, bounds)
    }
  }

  const torso = boundsByBone.get('torso')
  const head = boundsByBone.get('head')
  const armL = boundsByBone.get('armL')
  const armR = boundsByBone.get('armR')
  const legL = boundsByBone.get('legL')
  const legR = boundsByBone.get('legR')

  const legTops = [legL, legR]
    .filter((bounds): bounds is PartBounds => Boolean(bounds))
    .map((bounds) => bounds.cy - bounds.h / 2)
  const torsoBottom = torso ? torso.cy + torso.h / 2 : null
  const torsoCenterY = torso ? torso.cy : (torsoBottom ?? (legTops[0] ?? 0)) - 60
  const targets = new Map<string, { x: number; y: number }>()

  if (torso) targets.set('torso', { x: torso.cx, y: torsoBottom ?? torso.cy })
  if (head) {
    targets.set('head', {
      x: head.cx,
      y: head.cy + head.h / 2 - Math.min(6, head.h * 0.06)
    })
  }
  const armTarget = (bounds: PartBounds | undefined, side: 'L' | 'R'): { x: number; y: number } | null => {
    if (!bounds) return null
    const innerX = side === 'L' ? bounds.cx + bounds.w / 2 : bounds.cx - bounds.w / 2
    const top = bounds.cy - bounds.h / 2
    const bottom = bounds.cy + bounds.h / 2
    const inset = Math.min(6, bounds.h * 0.08)
    if (Math.abs(top - torsoCenterY) <= Math.abs(bottom - torsoCenterY)) {
      return { x: innerX, y: top + inset }
    }
    return { x: innerX, y: bottom - inset }
  }
  const armLTarget = armTarget(armL, 'L')
  const armRTarget = armTarget(armR, 'R')
  if (armLTarget) targets.set('armL', armLTarget)
  if (armRTarget) targets.set('armR', armRTarget)
  const legTarget = (bounds: PartBounds | undefined): { x: number; y: number } | null =>
    bounds ? { x: bounds.cx, y: bounds.cy - bounds.h / 2 + Math.min(4, bounds.h * 0.04) } : null
  const legLTarget = legTarget(legL)
  const legRTarget = legTarget(legR)
  if (legLTarget) targets.set('legL', legLTarget)
  if (legRTarget) targets.set('legR', legRTarget)

  if (targets.size === 0) return false

  const byId = new Map(pack.rig.bones.map((bone) => [bone.id, bone]))
  const newWorlds = new Map(worlds)
  for (const [id, target] of targets) newWorlds.set(id, target)
  const applied = new Set<string>()
  const applyBone = (id: string): void => {
    if (applied.has(id)) return
    const bone = byId.get(id)
    if (!bone) return
    if (bone.parent) applyBone(bone.parent)
    const target = newWorlds.get(id) ?? { x: 0, y: 0 }
    const parent = bone.parent ? newWorlds.get(bone.parent) ?? { x: 0, y: 0 } : { x: 0, y: 0 }
    bone.x = target.x - parent.x
    bone.y = target.y - parent.y
    applied.add(id)
  }
  for (const bone of pack.rig.bones) applyBone(bone.id)

  for (const slot of pack.rig.slots) {
    const before = worlds.get(slot.bone) ?? { x: 0, y: 0 }
    const after = newWorlds.get(slot.bone) ?? before
    slot.x += before.x - after.x
    slot.y += before.y - after.y
  }
  return true
}
