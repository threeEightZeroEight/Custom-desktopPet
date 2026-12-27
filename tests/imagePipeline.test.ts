import { describe, expect, it } from 'vitest'
import type { PetPack, PetPart } from '../src/shared/types'
import { analyzeImageData, buildRigFromParts, randomizePack } from '../src/renderer/shared/imagePipeline'
import { buildPose } from '../src/renderer/shared/animation'

function makeCharacterImage(width = 200, height = 300): ImageData {
  const data = new Uint8ClampedArray(width * height * 4)
  const paint = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const offset = (y * width + x) * 4
    data[offset] = r
    data[offset + 1] = g
    data[offset + 2] = b
    data[offset + 3] = a
  }
  const ellipse = (cx: number, cy: number, rx: number, ry: number, r: number, g: number, b: number) => {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / rx
        const dy = (y - cy) / ry
        if (dx * dx + dy * dy <= 1) paint(x, y, r, g, b)
      }
    }
  }
  const rect = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) paint(x, y, r, g, b)
  }

  ellipse(100, 68, 46, 42, 242, 139, 107)
  rect(60, 108, 140, 200, 47, 143, 131)
  rect(30, 120, 58, 190, 232, 117, 90)
  rect(142, 120, 170, 190, 232, 117, 90)
  rect(68, 198, 98, 282, 37, 111, 102)
  rect(102, 198, 132, 282, 37, 111, 102)
  ellipse(82, 64, 5, 7, 20, 20, 20)
  ellipse(118, 64, 5, 7, 20, 20, 20)
  rect(91, 88, 109, 92, 20, 20, 20)

  return { width, height, data, colorSpace: 'srgb' } as ImageData
}

describe('facial feature detection', () => {
  function makeOutlinedFace(width = 200, height = 300): ImageData {
    const data = new Uint8ClampedArray(width * height * 4)
    const paint = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return
      const offset = (y * width + x) * 4
      data[offset] = r
      data[offset + 1] = g
      data[offset + 2] = b
      data[offset + 3] = a
    }
    const ellipse = (cx: number, cy: number, rx: number, ry: number, r: number, g: number, b: number) => {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
          const dx = (x - cx) / rx
          const dy = (y - cy) / ry
          if (dx * dx + dy * dy <= 1) paint(x, y, r, g, b)
        }
      }
    }
    const rect = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) paint(x, y, r, g, b)
    }
    const SKIN = [240, 200, 160] as const
    const INK = [20, 20, 20] as const
    ellipse(100, 68, 46, 42, ...SKIN)
    rect(60, 108, 140, 200, 60, 110, 190)
    rect(30, 120, 58, 190, 60, 110, 190)
    rect(142, 120, 170, 190, 60, 110, 190)
    rect(68, 198, 98, 282, 40, 70, 130)
    rect(102, 198, 132, 282, 40, 70, 130)
    // Outlined eyes: dark rings with skin-coloured interiors (same colour as the face).
    for (const cx of [82, 118]) {
      ellipse(cx, 64, 9, 11, ...INK)
      ellipse(cx, 64, 6, 8, ...SKIN)
    }
    // Round open mouth.
    ellipse(100, 92, 8, 7, 200, 60, 60)

    return { width, height, data, colorSpace: 'srgb' } as ImageData
  }

  it('finds outlined eyes and round mouths by contrast, filling holes', () => {
    const analysis = analyzeImageData(makeOutlinedFace())
    const byLabel = new Map(analysis.parts.map((part) => [part.label, part]))
    const eyeL = byLabel.get('eyeL')
    const eyeR = byLabel.get('eyeR')
    const mouth = byLabel.get('mouth')
    expect(eyeL).toBeDefined()
    expect(eyeR).toBeDefined()
    expect(mouth).toBeDefined()
    // Filled eyes cover the whole ellipse, not just the dark ring.
    expect(eyeL!.area).toBeGreaterThan(240)
    expect(eyeL!.rect.width).toBeGreaterThanOrEqual(17)
    expect(mouth!.rect.width).toBeGreaterThanOrEqual(14)
    expect(mouth!.rect.height).toBeGreaterThanOrEqual(12)
    expect(analysis.fitScore).toBeGreaterThanOrEqual(95)
  })
})

describe('body silhouette splitting', () => {
  function makeMergedArmsCharacter(width = 200, height = 300): ImageData {
    const data = new Uint8ClampedArray(width * height * 4)
    const paint = (x: number, y: number, r: number, g: number, b: number) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return
      const offset = (y * width + x) * 4
      data[offset] = r
      data[offset + 1] = g
      data[offset + 2] = b
      data[offset + 3] = 255
    }
    const ellipse = (cx: number, cy: number, rx: number, ry: number, r: number, g: number, b: number) => {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
          const dx = (x - cx) / rx
          const dy = (y - cy) / ry
          if (dx * dx + dy * dy <= 1) paint(x, y, r, g, b)
        }
      }
    }
    const rect = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) paint(x, y, r, g, b)
    }
    ellipse(100, 68, 46, 42, 242, 139, 107)
    // Torso and arms touch (no background gap between them).
    rect(60, 108, 140, 200, 47, 143, 131)
    rect(30, 120, 62, 190, 232, 117, 90)
    rect(138, 120, 170, 190, 232, 117, 90)
    rect(68, 198, 98, 282, 37, 111, 102)
    rect(102, 198, 132, 282, 37, 111, 102)
    return { width, height, data, colorSpace: 'srgb' } as ImageData
  }

  it('carves merged arms only below the shoulders and adds a note', () => {
    const analysis = analyzeImageData(makeMergedArmsCharacter())
    const byLabel = new Map(analysis.parts.map((part) => [part.label, part]))
    expect(byLabel.get('armL')).toBeDefined()
    expect(byLabel.get('armR')).toBeDefined()
    expect(byLabel.get('torso')).toBeDefined()
    expect(byLabel.get('torso')!.rect.y).toBeLessThan(115)
    expect(byLabel.get('armL')!.rect.y).toBeGreaterThanOrEqual(119)
    expect(byLabel.get('armR')!.rect.y).toBeGreaterThanOrEqual(119)
    expect(analysis.notes.some((note) => note.includes('手臂和身体连在一起'))).toBe(true)
  })
})

describe('local heuristic image pipeline', () => {
  it('splits a simple character into semantic parts', () => {
    const analysis = analyzeImageData(makeCharacterImage())
    const labels = new Set(analysis.parts.map((part) => part.label))
    expect(labels.has('head')).toBe(true)
    expect(labels.has('torso')).toBe(true)
    expect(labels.has('armL')).toBe(true)
    expect(labels.has('armR')).toBe(true)
    expect(labels.has('legL')).toBe(true)
    expect(labels.has('legR')).toBe(true)
    expect(labels.has('eyeL')).toBe(true)
    expect(labels.has('eyeR')).toBe(true)
    expect(labels.has('mouth')).toBe(true)
    expect(analysis.fitScore).toBeGreaterThanOrEqual(80)
    expect(analysis.bbox.width).toBeGreaterThan(100)
  })

  it('builds a rig with a standard bone hierarchy and slots', () => {
    const analysis = analyzeImageData(makeCharacterImage())
    const parts: PetPart[] = analysis.parts.map((part) => ({
      id: `part-${part.label}`,
      label: part.label,
      dataUrl: 'data:image/png;base64,',
      width: part.rect.width,
      height: part.rect.height
    }))
    const rig = buildRigFromParts(parts, analysis.parts, analysis.bbox, analysis.fitScore, analysis.notes)
    expect(rig.bones.map((bone) => bone.id)).toEqual([
      'root',
      'torso',
      'head',
      'armL',
      'armR',
      'legL',
      'legR'
    ])
    expect(rig.slots.find((slot) => slot.id === 'slot-eyeL')?.bone).toBe('head')
    expect(rig.slots.find((slot) => slot.id === 'slot-torso')?.bone).toBe('torso')
    expect(rig.fitScore).toBe(analysis.fitScore)
    expect(rig.height).toBe(300)
  })

  it('randomizes slots for the abstract mode without touching parts', () => {
    const analysis = analyzeImageData(makeCharacterImage())
    const parts: PetPart[] = analysis.parts.map((part) => ({
      id: `part-${part.label}`,
      label: part.label,
      dataUrl: 'data:image/png;base64,',
      width: part.rect.width,
      height: part.rect.height
    }))
    const rig = buildRigFromParts(parts, analysis.parts, analysis.bbox, 90, [])
    const pack: PetPack = {
      id: 'pet-test',
      name: '测试宠物',
      createdAt: new Date().toISOString(),
      parts,
      rig
    }
    const randomized = randomizePack(pack)
    expect(randomized.parts).toBe(pack.parts)
    expect(randomized.rig.abstractLevel).toBe(80)
    expect(randomized.rig.fitScore).toBeLessThan(pack.rig.fitScore)
    expect(randomized.rig.notes.some((note) => note.includes('随机重组'))).toBe(true)
  })

  it('adds chaos to the pose only when abstract level is high', () => {
    const analysis = analyzeImageData(makeCharacterImage())
    const parts: PetPart[] = analysis.parts.map((part) => ({
      id: `part-${part.label}`,
      label: part.label,
      dataUrl: 'data:image/png;base64,',
      width: part.rect.width,
      height: part.rect.height
    }))
    const rig = buildRigFromParts(parts, analysis.parts, analysis.bbox, 90, [])
    const calm = buildPose(rig, 'idle', 1.3, 0)
    const chaotic = buildPose(rig, 'idle', 1.3, 100)
    expect(Math.abs(calm.bones.torso.rot ?? 0)).toBeLessThan(0.1)
    expect(Math.abs(chaotic.bones.torso.rot ?? 0)).toBeGreaterThan(0.01)
    expect(Object.keys(chaotic.slots).length).toBe(rig.slots.length)
  })
})
