import { describe, expect, it } from 'vitest'
import type { PetPack, PetPart, RigBone, RigSlot } from '../src/shared/types'
import {
  addPartFromSlice,
  alignBonesToParts,
  boneWorldPositions,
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
  slotLayerIndex
} from '../src/renderer/shared/rigEditing'
import { computeSliceMapping, mapSliceRect, mapSliceRectFromSource } from '../src/renderer/shared/imagePipeline'

const bones: RigBone[] = [
  { id: 'root', parent: null, x: 0, y: 0 },
  { id: 'torso', parent: 'root', x: 0, y: -132 },
  { id: 'head', parent: 'torso', x: 0, y: -92 },
  { id: 'armL', parent: 'torso', x: -72, y: 0 },
  { id: 'armR', parent: 'torso', x: 72, y: 0 },
  { id: 'legL', parent: 'root', x: -32, y: -72 },
  { id: 'legR', parent: 'root', x: 32, y: -72 }
]

function makePack(): PetPack {
  const parts: PetPart[] = [
    { id: 'part-torso', label: 'torso', dataUrl: 'data:torso', width: 100, height: 100 },
    { id: 'part-head', label: 'head', dataUrl: 'data:head', width: 80, height: 80 },
    { id: 'part-armL', label: 'armL', dataUrl: 'data:arm', width: 20, height: 60 }
  ]
  const slots: RigSlot[] = [
    { id: 'slot-torso', bone: 'torso', partId: 'part-torso', x: 0, y: 0, z: 20 },
    { id: 'slot-head', bone: 'head', partId: 'part-head', x: 0, y: 8, z: 40 },
    { id: 'slot-armL', bone: 'armL', partId: 'part-armL', x: -8, y: 6, z: 30 }
  ]
  return {
    id: 'pet-test',
    name: 'Test',
    createdAt: '2026-01-01T00:00:00.000Z',
    parts,
    rig: {
      version: 1,
      width: 320,
      height: 300,
      bones: bones.map((bone) => ({ ...bone })),
      slots,
      fitScore: 90,
      abstractLevel: 0,
      notes: []
    }
  }
}

describe('rig editing', () => {
  it('computes bone world positions through the hierarchy', () => {
    const worlds = boneWorldPositions(bones)
    expect(worlds.get('root')).toEqual({ x: 0, y: 0 })
    expect(worlds.get('torso')).toEqual({ x: 0, y: -132 })
    expect(worlds.get('head')).toEqual({ x: 0, y: -224 })
    expect(worlds.get('armL')).toEqual({ x: -72, y: -132 })
    expect(worlds.get('legR')).toEqual({ x: 32, y: -72 })
  })

  it('orders slots by z and moves them forward, backward, to front and to back', () => {
    const pack = makePack()
    const rig = pack.rig
    expect(orderedSlots(rig).map((slot) => slot.id)).toEqual([
      'slot-torso',
      'slot-armL',
      'slot-head'
    ])

    expect(moveSlot(rig, 'slot-torso', 'forward')).toBe(true)
    expect(orderedSlots(rig).map((slot) => slot.id)).toEqual([
      'slot-armL',
      'slot-torso',
      'slot-head'
    ])
    expect(orderedSlots(rig).map((slot) => slot.z)).toEqual([10, 20, 30])

    expect(moveSlot(rig, 'slot-armL', 'front')).toBe(true)
    expect(orderedSlots(rig).map((slot) => slot.id)).toEqual([
      'slot-torso',
      'slot-head',
      'slot-armL'
    ])
    expect(moveSlot(rig, 'slot-armL', 'back')).toBe(true)
    expect(orderedSlots(rig).map((slot) => slot.id)).toEqual([
      'slot-armL',
      'slot-torso',
      'slot-head'
    ])
    expect(slotLayerIndex(rig, 'slot-head')).toBe(3)
    expect(slotLayerIndex(rig, 'missing')).toBe(0)

    expect(moveSlot(rig, 'slot-armL', 'backward')).toBe(false)
    expect(moveSlot(rig, 'slot-head', 'forward')).toBe(false)
    expect(moveSlot(rig, 'slot-nope', 'front')).toBe(false)
  })

  it('rebinds a slot to another bone without moving it in the rest pose', () => {
    const pack = makePack()
    const rig = pack.rig
    const slot = rig.slots.find((item) => item.id === 'slot-head')!
    const worldBefore = { x: slot.x + 0, y: slot.y + -224 }
    expect(setSlotBone(rig, 'slot-head', 'torso')).toBe(true)
    expect(slot.bone).toBe('torso')
    expect(slot.x).toBe(0)
    expect(slot.y).toBe(-84)
    const worlds = boneWorldPositions(rig.bones)
    const torso = worlds.get('torso')!
    expect({ x: slot.x + torso.x, y: slot.y + torso.y }).toEqual(worldBefore)
    expect(setSlotBone(rig, 'slot-head', 'torso')).toBe(false)
    expect(setSlotBone(rig, 'slot-head', 'nope')).toBe(false)
  })

  it('renames, replaces, transforms and removes parts', () => {
    const pack = makePack()
    renamePart(pack, 'part-head', '  大脑袋  ')
    expect(pack.parts.find((part) => part.id === 'part-head')?.name).toBe('大脑袋')
    renamePart(pack, 'part-head', '   ')
    expect(pack.parts.find((part) => part.id === 'part-head')?.name).toBeUndefined()

    expect(
      replacePartImage(pack, 'part-armL', { dataUrl: 'data:new', width: 30, height: 70 })
    ).toBe(true)
    const arm = pack.parts.find((part) => part.id === 'part-armL')!
    expect(arm.dataUrl).toBe('data:new')
    expect(arm.width).toBe(30)
    expect(arm.height).toBe(70)
    expect(replacePartImage(pack, 'missing', { dataUrl: 'x', width: 1, height: 1 })).toBe(false)

    const slot = pack.rig.slots[0]
    slot.rotation = 1.2
    slot.scaleX = 2
    slot.scaleY = 0.5
    slot.flipX = true
    slot.flipY = true
    resetSlotTransform(slot)
    expect(slot.rotation).toBe(0)
    expect(slot.scaleX).toBe(1)
    expect(slot.scaleY).toBe(1)
    expect(slot.flipX).toBe(false)
    expect(slot.flipY).toBe(false)

    expect(removePart(pack, 'part-armL')).toBe(true)
    expect(pack.parts.map((part) => part.id)).toEqual(['part-torso', 'part-head'])
    expect(pack.rig.slots.map((item) => item.id)).toEqual(['slot-torso', 'slot-head'])
    expect(pack.rig.slots.map((item) => item.z)).toEqual([10, 20])
    expect(removePart(pack, 'part-torso')).toBe(true)
    expect(removePart(pack, 'part-head')).toBe(false)
    expect(pack.parts).toHaveLength(1)
  })

  it('relabels a part, e.g. turning a slice into an eye or mouth', () => {
    const pack = makePack()
    expect(relabelPart(pack, 'part-armL', 'mouth')).toBe(true)
    expect(pack.parts.find((part) => part.id === 'part-armL')?.label).toBe('mouth')
    expect(relabelPart(pack, 'part-armL', 'mouth')).toBe(false)
    expect(relabelPart(pack, 'missing', 'eyeL')).toBe(false)
  })

  it('adds a manually sliced part on the chosen bone at the cut position', () => {
    const pack = makePack()
    const { part, slot } = addPartFromSlice(pack, {
      label: 'accessory',
      bone: 'head',
      dataUrl: 'data:slice',
      width: 40,
      height: 20,
      centerX: 20,
      centerY: -220,
      idSeed: 'abc'
    })
    expect(part.id).toBe('part-slice-abc')
    expect(part.label).toBe('accessory')
    expect(slot.id).toBe('slot-slice-abc')
    expect(slot.partId).toBe(part.id)
    expect(slot.bone).toBe('head')
    expect(slot.x).toBe(20)
    expect(slot.y).toBe(4)
    expect(slot.z).toBe(50)
    expect(pack.parts).toHaveLength(4)
    expect(pack.rig.slots).toHaveLength(4)

    normalizeSlotOrder(pack.rig)
    expect(orderedSlots(pack.rig).at(-1)?.id).toBe('slot-slice-abc')
    expect(orderedSlots(pack.rig).map((item) => item.z)).toEqual([10, 20, 30, 40])
  })

  it('repositions a part by its design centre while keeping its transform', () => {
    const pack = makePack()
    const slot = pack.rig.slots.find((item) => item.id === 'slot-armL')!
    slot.rotation = 0.4
    slot.scaleX = 1.5
    expect(repositionPart(pack, 'part-armL', 10, -200)).toBe(true)
    expect(slot.x).toBe(82)
    expect(slot.y).toBe(-68)
    expect(slot.rotation).toBe(0.4)
    expect(slot.scaleX).toBe(1.5)
    expect(repositionPart(pack, 'missing', 0, 0)).toBe(false)
  })
})

describe('manual slice mapping', () => {
  function makeCutoutImageData(): ImageData {
    const width = 100
    const height = 100
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 10; y < 90; y++) {
      for (let x = 20; x < 60; x++) {
        const offset = (y * width + x) * 4
        data[offset] = 240
        data[offset + 1] = 240
        data[offset + 2] = 240
        data[offset + 3] = 255
      }
    }
    return { width, height, data, colorSpace: 'srgb' } as ImageData
  }

  it('maps cutout pixels to design units like the automatic rig builder', () => {
    const imageData = makeCutoutImageData()
    const mapping = computeSliceMapping(imageData)
    expect(mapping.bbox).toEqual({ x: 20, y: 10, width: 40, height: 80 })
    expect(mapping.scale).toBeCloseTo(3.75, 5)

    const top = mapSliceRect({ x: 20, y: 10, width: 40, height: 40 }, mapping)
    expect(top.centerX).toBeCloseTo(0, 5)
    expect(top.centerY).toBeCloseTo(-225, 5)
    expect(top.width).toBeCloseTo(150, 5)
    expect(top.height).toBeCloseTo(150, 5)

    const bottom = mapSliceRect({ x: 20, y: 50, width: 40, height: 40 }, mapping)
    expect(bottom.centerY).toBeCloseTo(-75, 5)
  })

  it('maps slices cut from a differently sized source through the cutout mapping', () => {
    const mapping = { scale: 3.75, bbox: { x: 20, y: 10, width: 40, height: 80 } }
    const fromCutout = mapSliceRect({ x: 20, y: 50, width: 40, height: 40 }, mapping)
    const fromSource = mapSliceRectFromSource(
      { x: 40, y: 100, width: 80, height: 80 },
      { width: 200, height: 200 },
      { width: 100, height: 100 },
      mapping
    )
    expect(fromSource.x).toBeCloseTo(fromCutout.x, 5)
    expect(fromSource.y).toBeCloseTo(fromCutout.y, 5)
    expect(fromSource.width).toBeCloseTo(fromCutout.width, 5)
    expect(fromSource.height).toBeCloseTo(fromCutout.height, 5)
    expect(fromSource.centerX).toBeCloseTo(fromCutout.centerX, 5)
    expect(fromSource.centerY).toBeCloseTo(fromCutout.centerY, 5)
  })

  it('falls back to the full image when there is no alpha', () => {
    const width = 64
    const height = 32
    const data = new Uint8ClampedArray(width * height * 4).fill(255)
    const mapping = computeSliceMapping({ width, height, data, colorSpace: 'srgb' } as ImageData)
    expect(mapping.bbox).toEqual({ x: 0, y: 0, width: 64, height: 32 })
    expect(mapping.scale).toBeCloseTo(5, 5)
  })
})

describe('bone joint editing', () => {
  it('moves a joint in world space without shifting its parts or parent', () => {
    const pack = makePack()
    const before = boneWorldPositions(pack.rig.bones)
    const slotBefore = pack.rig.slots.find((slot) => slot.id === 'slot-armL')!
    const centerBefore = {
      x: before.get('armL')!.x + slotBefore.x,
      y: before.get('armL')!.y + slotBefore.y
    }

    expect(moveBoneWorld(pack, 'armL', -40, -100)).toBe(true)
    const after = boneWorldPositions(pack.rig.bones)
    expect(after.get('armL')).toEqual({ x: -40, y: -100 })
    expect(after.get('torso')).toEqual(before.get('torso'))
    const slotAfter = pack.rig.slots.find((slot) => slot.id === 'slot-armL')!
    expect(after.get('armL')!.x + slotAfter.x).toBeCloseTo(centerBefore.x, 5)
    expect(after.get('armL')!.y + slotAfter.y).toBeCloseTo(centerBefore.y, 5)
  })

  it('keeps child bones in place when a parent joint moves and refuses root', () => {
    const pack = makePack()
    const before = boneWorldPositions(pack.rig.bones)
    expect(moveBoneWorld(pack, 'torso', 20, -100)).toBe(true)
    const after = boneWorldPositions(pack.rig.bones)
    expect(after.get('head')).toEqual(before.get('head'))
    expect(after.get('armL')).toEqual(before.get('armL'))
    expect(moveBoneWorld(pack, 'root', 10, 10)).toBe(false)
    expect(boneWorldPositions(pack.rig.bones).get('root')).toEqual({ x: 0, y: 0 })
  })

  it('aligns joints to the edges of their parts while keeping the rest pose intact', () => {
    const pack = makePack()
    const before = boneWorldPositions(pack.rig.bones)
    const centers = (worlds: ReturnType<typeof boneWorldPositions>) =>
      Object.fromEntries(
        pack.rig.slots.map((slot) => {
          const world = worlds.get(slot.bone)!
          return [slot.id, { x: world.x + slot.x, y: world.y + slot.y }]
        })
      )
    const centersBefore = centers(before)

    expect(alignBonesToParts(pack)).toBe(true)
    const after = boneWorldPositions(pack.rig.bones)
    // Torso pivots at the bottom centre of its part.
    expect(after.get('torso')!.x).toBeCloseTo(0, 5)
    expect(after.get('torso')!.y).toBeCloseTo(-82, 5)
    // Head hinges at the bottom of the head part, slightly inset.
    expect(after.get('head')!.x).toBeCloseTo(0, 5)
    expect(after.get('head')!.y).toBeCloseTo(-180.8, 5)
    // The left arm hinges at the inner edge of the arm part, near its top.
    expect(after.get('armL')!.x).toBeCloseTo(-70, 5)
    expect(after.get('armL')!.y).toBeCloseTo(-151.2, 5)
    // Part centres are unchanged so the resting image does not move.
    const centersAfter = centers(after)
    for (const id of Object.keys(centersBefore)) {
      expect(centersAfter[id].x).toBeCloseTo(centersBefore[id].x, 5)
      expect(centersAfter[id].y).toBeCloseTo(centersBefore[id].y, 5)
    }
  })
})
