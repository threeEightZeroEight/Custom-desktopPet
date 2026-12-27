import { describe, expect, it } from 'vitest'
import type { PetPack, PetPart, RigBone, RigSlot } from '../src/shared/types'
import { applyMat, type Pose } from '../src/renderer/shared/rigMath'
import {
  clampStretch,
  computeSkinSlots,
  invertMat,
  jointLocalPoint,
  skinPoint,
  skinRestPoint
} from '../src/renderer/shared/rigSkin'

const bones: RigBone[] = [
  { id: 'root', parent: null, x: 0, y: 0 },
  { id: 'torso', parent: 'root', x: 0, y: 0 },
  { id: 'head', parent: 'torso', x: 0, y: -100 },
  { id: 'armL', parent: 'torso', x: -50, y: 0 }
]

function makePack(stretch?: number): PetPack {
  const parts: PetPart[] = [
    { id: 'part-torso', label: 'torso', dataUrl: 'data:torso', width: 100, height: 100 },
    { id: 'part-head', label: 'head', dataUrl: 'data:head', width: 80, height: 80 },
    { id: 'part-armL', label: 'armL', dataUrl: 'data:arm', width: 20, height: 80 },
    { id: 'part-eyeL', label: 'eyeL', dataUrl: 'data:eye', width: 20, height: 20 }
  ]
  const slots: RigSlot[] = [
    { id: 'slot-torso', bone: 'torso', partId: 'part-torso', x: 0, y: 0, z: 20 },
    { id: 'slot-head', bone: 'head', partId: 'part-head', x: 0, y: -40, z: 40 },
    { id: 'slot-armL', bone: 'armL', partId: 'part-armL', x: 0, y: 40, z: 30 },
    { id: 'slot-eyeL', bone: 'head', partId: 'part-eyeL', x: 0, y: -10, z: 50 }
  ]
  return {
    id: 'pet-skin',
    name: 'Skin',
    createdAt: '2026-01-01T00:00:00.000Z',
    parts,
    rig: {
      version: 1,
      width: 320,
      height: 300,
      bones,
      slots,
      fitScore: 90,
      abstractLevel: 0,
      stretch,
      notes: []
    }
  }
}

function restPose(): Pose {
  return { bones: {}, slots: {} }
}

describe('rig skinning', () => {
  it('defaults stretch to 100 and clamps values into 0 - 100', () => {
    expect(clampStretch(undefined)).toBe(100)
    expect(clampStretch(Number.NaN)).toBe(100)
    expect(clampStretch(-20)).toBe(0)
    expect(clampStretch(140)).toBe(100)
    expect(clampStretch(45)).toBe(45)
  })

  it('inverts affine matrices', () => {
    const m = invertMat([2, 0.5, -0.25, 3, 12, -7])!
    const product = [
      m[0] * 2 + m[2] * 0.5,
      m[1] * 2 + m[3] * 0.5,
      m[0] * -0.25 + m[2] * 3,
      m[1] * -0.25 + m[3] * 3,
      m[0] * 12 + m[2] * -7 + m[4],
      m[1] * 12 + m[3] * -7 + m[5]
    ]
    expect(product[0]).toBeCloseTo(1, 6)
    expect(product[1]).toBeCloseTo(0, 6)
    expect(product[2]).toBeCloseTo(0, 6)
    expect(product[3]).toBeCloseTo(1, 6)
    expect(product[4]).toBeCloseTo(0, 6)
    expect(product[5]).toBeCloseTo(0, 6)
    expect(invertMat([0, 0, 0, 0, 1, 1])).toBeNull()
  })

  it('glues primary parts to their parent joint and lets extras ride on them', () => {
    const pack = makePack(100)
    const skins = computeSkinSlots(pack, restPose())

    expect(skins.get('slot-torso')!.influences).toHaveLength(0)
    const head = skins.get('slot-head')!
    expect(head.influences).toHaveLength(1)
    expect(head.influences[0].joint).toEqual([0, -100])
    expect(head.influences[0].radius).toBeCloseTo(80 * 0.95, 5)
    const arm = skins.get('slot-armL')!
    expect(arm.influences).toHaveLength(1)
    expect(arm.influences[0].joint).toEqual([-50, 0])
    expect(arm.influences[0].radius).toBeCloseTo(80 * 0.95, 5)

    // The eye shares the head bone: it is not skinned on its own, it rides
    // along with the head part's deformation field instead.
    const eye = skins.get('slot-eyeL')!
    expect(eye.influences).toHaveLength(0)
    expect(eye.rideOn?.slotId).toBe('slot-head')

    const pose: Pose = { bones: { head: { rot: 0.6 } }, slots: {} }
    const rotated = computeSkinSlots(pack, pose)
    const rotatedHead = rotated.get('slot-head')!
    const rotatedEye = rotated.get('slot-eyeL')!
    const eyeCenterRest = applyMat(rotatedEye.restMatrix, 0, 0)
    const headAtEye = skinRestPoint(rotatedHead, eyeCenterRest[0], eyeCenterRest[1])
    const eyeAtCenter = skinPoint(rotatedEye, 0, 0)
    expect(eyeAtCenter[0]).toBeCloseTo(headAtEye[0], 5)
    expect(eyeAtCenter[1]).toBeCloseTo(headAtEye[1], 5)

    // Blinking still scales the eye around its centre, which stays glued to the head.
    const blinkPose: Pose = { bones: { head: { rot: 0.6 } }, slots: { 'slot-eyeL': { sy: 0.12 } } }
    const blinked = computeSkinSlots(pack, blinkPose).get('slot-eyeL')!
    const blinkCenter = skinPoint(blinked, 0, 0)
    expect(blinkCenter[0]).toBeCloseTo(headAtEye[0], 5)
    expect(blinkCenter[1]).toBeCloseTo(headAtEye[1], 5)
    const blinkTop = skinPoint(blinked, 0, -10)
    const openTop = skinPoint(rotatedEye, 0, -10)
    expect(Math.abs(blinkTop[1] - blinkCenter[1])).toBeLessThan(Math.abs(openTop[1] - eyeAtCenter[1]))
  })

  it('stretches the arm between the torso joint and its own rotated body', () => {
    const pack = makePack(100)
    const pose: Pose = { bones: { torso: { rot: 0.3 }, armL: { rot: 1.2 } }, slots: {} }
    const skins = computeSkinSlots(pack, pose)
    const arm = skins.get('slot-armL')!
    const joint = jointLocalPoint(arm, arm.influences[0].joint)!
    expect(joint[0]).toBeCloseTo(0, 5)
    expect(joint[1]).toBeCloseTo(-40, 5)

    // At the joint the arm follows the torso exactly, which is also where its
    // own bone pivot sits, so there is no seam.
    const jointPosed = skinPoint(arm, joint[0], joint[1])
    const jointRigid = applyMat(arm.poseMatrix, joint[0], joint[1])
    expect(jointPosed[0]).toBeCloseTo(jointRigid[0], 5)
    expect(jointPosed[1]).toBeCloseTo(jointRigid[1], 5)

    // Half way down the arm the skin is a blend, so it bends away from the rigid pose.
    const middlePosed = skinPoint(arm, 0, 0)
    const middleRigid = applyMat(arm.poseMatrix, 0, 0)
    expect(Math.hypot(middlePosed[0] - middleRigid[0], middlePosed[1] - middleRigid[1])).toBeGreaterThan(5)

    // The far end is outside the falloff and moves rigidly with the arm.
    const tipPosed = skinPoint(arm, 0, 40)
    const tipRigid = applyMat(arm.poseMatrix, 0, 40)
    expect(tipPosed[0]).toBeCloseTo(tipRigid[0], 5)
    expect(tipPosed[1]).toBeCloseTo(tipRigid[1], 5)
  })

  it('turns the stretch down with the slider and off at zero', () => {
    const pose: Pose = { bones: { torso: { rot: 0.3 }, armL: { rot: 1.2 } }, slots: {} }
    const displacement = (stretch: number): number => {
      const arm = computeSkinSlots(makePack(stretch), pose).get('slot-armL')!
      const posed = skinPoint(arm, 0, 0)
      const rigid = applyMat(arm.poseMatrix, 0, 0)
      return Math.hypot(posed[0] - rigid[0], posed[1] - rigid[1])
    }
    expect(displacement(0)).toBeCloseTo(0, 6)
    expect(displacement(50)).toBeGreaterThan(0)
    expect(displacement(100)).toBeGreaterThan(displacement(50))
  })

  it('keeps the neck attached when the head lifts or tilts', () => {
    const pack = makePack(100)
    const pose: Pose = { bones: { head: { dy: -10, rot: 0.2 } }, slots: {} }
    const head = computeSkinSlots(pack, pose).get('slot-head')!
    const joint = jointLocalPoint(head, head.influences[0].joint)!

    // The bottom edge stays on the torso while the rigid head would have lifted.
    const bottom = skinPoint(head, joint[0], joint[1])
    const bottomRigid = applyMat(head.poseMatrix, joint[0], joint[1])
    expect(bottom[0]).toBeCloseTo(0, 5)
    expect(bottom[1]).toBeCloseTo(-100, 5)
    expect(bottomRigid[1]).toBeCloseTo(-110, 5)

    // The top of the head is outside the falloff and moves rigidly with the head bone.
    const top = skinPoint(head, 0, -40)
    const topRigid = applyMat(head.poseMatrix, 0, -40)
    expect(top[0]).toBeCloseTo(topRigid[0], 5)
    expect(top[1]).toBeCloseTo(topRigid[1], 5)
  })
})
