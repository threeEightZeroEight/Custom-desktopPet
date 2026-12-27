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
