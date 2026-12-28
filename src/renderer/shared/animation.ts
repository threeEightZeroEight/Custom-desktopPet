import type { PetAnimation, PetPart, PetRig } from '../../shared/types'
import type { BonePose, Pose } from './rigMath'

export type PetState = PetAnimation | 'idle' | 'walk' | 'fall' | 'drag' | 'react' | 'sleep'

export const ANIMATION_DURATIONS: Record<PetAnimation | 'react', number> = {
  wave: 1.9,
  dance: 3.4,
  jump: 0.9,
  spin: 1.15,
  stretch: 1.7,
  curious: 2.3,
  sneeze: 0.95,
  react: 2.2
}

export function isOneShotState(state: PetState): boolean {
  return state in ANIMATION_DURATIONS
}

function emptyPose(rig: PetRig): Pose {
  const pose: Pose = { bones: {}, slots: {} }
  for (const bone of rig.bones) pose.bones[bone.id] = {}
  for (const slot of rig.slots) pose.slots[slot.id] = {}
  return pose
}

function bone(pose: Pose, id: string): BonePose {
  let value = pose.bones[id]
  if (!value) {
    value = {}
    pose.bones[id] = value
  }
  return value
}

function slot(pose: Pose, id: string): BonePose {
  let value = pose.slots[id]
  if (!value) {
    value = {}
    pose.slots[id] = value
  }
  return value
}

function hashString(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) / 4294967295
}

function applyClip(rig: PetRig, pose: Pose, state: PetState, time: number): void {
  const root = bone(pose, 'root')
  const torso = bone(pose, 'torso')
  const head = bone(pose, 'head')
  const armL = bone(pose, 'armL')
  const armR = bone(pose, 'armR')
  const legL = bone(pose, 'legL')
  const legR = bone(pose, 'legR')
  const eyeL = slot(pose, 'slot-eyeL')
  const eyeR = slot(pose, 'slot-eyeR')
  const mouth = slot(pose, 'slot-mouth')

  if (state === 'idle') {
    const breath = Math.sin(time * 2.0)
    root.dy = breath * 2.2
    torso.rot = Math.sin(time * 1.1) * 0.018
    head.rot = Math.sin(time * 0.9 + 0.4) * 0.035
    armL.rot = 0.08 + Math.sin(time * 1.5) * 0.045
    armR.rot = -0.08 - Math.sin(time * 1.5) * 0.045
    const blink = time % 4.4 > 4.18 ? 0.12 : 1
    eyeL.sy = blink
    eyeR.sy = blink
    mouth.sy = 1
    return
  }

  if (state === 'walk') {
    const phase = time * 9
    const swing = Math.sin(phase)
    root.dy = -Math.abs(swing) * 3.5
    torso.rot = swing * 0.04
    head.rot = -swing * 0.025
    armL.rot = swing * 0.55
    armR.rot = -swing * 0.55
    legL.rot = -swing * 0.68
    legR.rot = swing * 0.68
    eyeL.sy = 1
    eyeR.sy = 1
    return
  }

  if (state === 'fall') {
    root.rot = Math.sin(time * 9) * 0.14
    armL.rot = 0.85 + Math.sin(time * 10) * 0.2
    armR.rot = -0.85 - Math.sin(time * 10) * 0.2
    legL.rot = Math.sin(time * 8) * 0.3
    legR.rot = -Math.sin(time * 8) * 0.3
    head.rot = Math.sin(time * 7) * 0.08
    eyeL.sy = 1.2
    eyeR.sy = 1.2
    mouth.sy = 1.4
    return
  }

  if (state === 'drag') {
    root.rot = Math.sin(time * 5) * 0.18
    armL.rot = 0.55 + Math.sin(time * 6) * 0.2
    armR.rot = -0.55 - Math.sin(time * 6) * 0.2
    legL.rot = Math.sin(time * 6) * 0.25
    legR.rot = -Math.sin(time * 6) * 0.25
    head.rot = Math.sin(time * 4) * 0.08
    eyeL.sy = 1.15
    eyeR.sy = 1.15
    mouth.sy = 1.5
    return
  }

  if (state === 'react') {
    const k = Math.sin(Math.min(1, time / 0.7) * Math.PI)
    head.rot = Math.sin(time * 15) * 0.1
    head.dy = -k * 6
    armL.rot = 0.7 * k
    armR.rot = -0.7 * k
    legL.rot = Math.sin(time * 12) * 0.12 * k
    legR.rot = -Math.sin(time * 12) * 0.12 * k
    eyeL.sy = 1 + k * 0.25
    eyeR.sy = 1 + k * 0.25
    mouth.sy = 1 + k * 0.9
    mouth.sx = 1 + k * 0.2
    return
  }

  if (state === 'sleep') {
    root.dy = Math.sin(time * 0.9) * 1.6
    head.rot = 0.12
    armL.rot = 0.12
    armR.rot = -0.12
    eyeL.sy = 0.12
    eyeR.sy = 0.12
    mouth.sy = 0.8
    return
  }

  if (state === 'wave') {
    root.dy = Math.sin(time * 4.2) * 1.6
    torso.rot = Math.sin(time * 3.1) * 0.035
    head.rot = Math.sin(time * 6.2) * 0.07
    armR.rot = -2.05 + Math.sin(time * 11) * 0.38
    armL.rot = 0.12 + Math.sin(time * 4.2) * 0.05
    legL.rot = 0.04
    legR.rot = -0.04
    eyeL.sy = 1
    eyeR.sy = 1
    mouth.sy = 1.35
    mouth.sx = 1.1
    return
  }

  if (state === 'dance') {
    const phase = time * 7.5
    const sway = Math.sin(phase)
    root.dy = -Math.abs(sway) * 4
    root.dx = Math.sin(phase * 0.5) * 7
    root.rot = Math.sin(phase * 0.5) * 0.06
    torso.rot = sway * 0.12
    head.rot = -sway * 0.11
    armL.rot = 1.75 + sway * 0.55
    armR.rot = -1.75 + sway * 0.55
    legL.rot = sway * 0.32
    legR.rot = -sway * 0.32
    eyeL.sy = 0.8 + Math.abs(sway) * 0.2
    eyeR.sy = 0.8 + Math.abs(sway) * 0.2
    mouth.sy = 1.2
    return
  }

  if (state === 'jump') {
    const k = Math.sin(Math.min(1, time / ANIMATION_DURATIONS.jump) * Math.PI)
    root.dy = -k * 46
    root.sy = 1 + k * 0.06
    root.sx = 1 - k * 0.03
    armL.rot = 1.9 * k
    armR.rot = -1.9 * k
    legL.rot = 0.38 * k
    legR.rot = -0.38 * k
    head.dy = -k * 5
    eyeL.sy = 1 + k * 0.25
    eyeR.sy = 1 + k * 0.25
    mouth.sy = 1 + k * 0.9
    mouth.sx = 1 + k * 0.15
    return
  }

  if (state === 'spin') {
    const p = Math.min(1, time / ANIMATION_DURATIONS.spin)
    const eased = p * p * (3 - 2 * p)
    root.rot = eased * Math.PI * 2
    root.dy = -Math.sin(p * Math.PI) * 22
    armL.rot = 1.05
    armR.rot = -1.05
    legL.rot = 0.12
    legR.rot = -0.12
    eyeL.sy = 1.15
    eyeR.sy = 1.15
    mouth.sy = 1.25
    return
  }

  if (state === 'stretch') {
    const k = Math.sin(Math.min(1, time / ANIMATION_DURATIONS.stretch) * Math.PI)
    root.dy = -k * 5
    torso.sy = 1 + k * 0.09
    head.dy = -k * 4
    head.rot = -0.08 * k
    armL.rot = 2.3 * k
    armR.rot = -2.3 * k
    legL.rot = 0.05 * k
    legR.rot = -0.05 * k
    eyeL.sy = 1 - k * 0.72
    eyeR.sy = 1 - k * 0.72
    mouth.sy = 1 + k * 1.1
    mouth.sx = 1 - k * 0.15
    return
  }

  if (state === 'curious') {
    const look = Math.sin(time * 2.4)
    head.rot = look * 0.34
    head.dx = look * 5
    torso.rot = Math.sin(time * 1.5) * 0.07
    root.dy = Math.sin(time * 3.2) * 1.8
    armL.rot = 0.1 + Math.sin(time * 2.4) * 0.08
    armR.rot = -0.1 - Math.sin(time * 2.4) * 0.08
    eyeL.sy = 1.15
    eyeR.sy = 1.15
    mouth.sy = 0.85
    return
  }

  if (state === 'sneeze') {
    if (time < 0.55) {
      const k = time / 0.55
      head.rot = -0.22 * k
      head.dy = -4 * k
      torso.rot = -0.06 * k
      eyeL.sy = 1 - 0.8 * k
      eyeR.sy = 1 - 0.8 * k
      mouth.sy = 0.9 - 0.25 * k
      armL.rot = 0.25 * k
      armR.rot = -0.25 * k
    } else {
      const k = Math.max(0, 1 - (time - 0.55) / 0.4)
      root.dx = Math.sin(time * 70) * k * 3.5
      head.rot = 0.3 * k
      head.dy = 7 * k
      torso.rot = 0.1 * k
      armL.rot = 1.0 * k
      armR.rot = -1.0 * k
      legL.rot = 0.18 * k
      legR.rot = -0.18 * k
      eyeL.sy = 1 + 0.35 * k
      eyeR.sy = 1 + 0.35 * k
      mouth.sy = 1 + 0.9 * k
      mouth.sx = 1 + 0.35 * k
    }
    return
  }
}

function applyChaos(rig: PetRig, pose: Pose, time: number, abstractLevel: number): void {
  const chaos = Math.max(0, Math.min(100, abstractLevel)) / 100
  if (chaos <= 0.01) return

  for (const rigBone of rig.bones) {
    const seed = hashString(rigBone.id)
    const target = bone(pose, rigBone.id)
    target.dx = (target.dx ?? 0) + Math.sin(time * 2.1 + seed * 6.28) * chaos * 14
    target.dy = (target.dy ?? 0) + Math.cos(time * 1.7 + seed * 4.1) * chaos * 10
    target.rot = (target.rot ?? 0) + Math.sin(time * 2.6 + seed * 9.2) * chaos * 0.35
  }

  for (const rigSlot of rig.slots) {
    const seed = hashString(rigSlot.id)
    const target = slot(pose, rigSlot.id)
    target.dx = (target.dx ?? 0) + Math.sin(time * 3.0 + seed * 5.0) * chaos * 20
    target.dy = (target.dy ?? 0) + Math.cos(time * 2.3 + seed * 7.0) * chaos * 16
    target.rot = (target.rot ?? 0) + Math.sin(time * 2.0 + seed * 11.0) * chaos * 0.5
    target.sx = (target.sx ?? 1) * (1 + Math.sin(time * 1.9 + seed * 3.0) * chaos * 0.25)
    target.sy = (target.sy ?? 1) * (1 + Math.cos(time * 2.2 + seed * 8.0) * chaos * 0.25)
  }
}

/**
 * Copies the blink / mouth pose channels onto every slot whose part is labelled
 * as an eye or mouth, so manually sliced face parts animate like the canonical
 * `slot-eyeL` / `slot-eyeR` / `slot-mouth` slots.
 */
function syncFaceSlots(rig: PetRig, pose: Pose, parts?: PetPart[]): void {
  if (!parts || parts.length === 0) return
  const labelByPart = new Map(parts.map((part) => [part.id, part.label]))
  const sourceByLabel: Record<string, string> = {
    eyeL: 'slot-eyeL',
    eyeR: 'slot-eyeR',
    mouth: 'slot-mouth'
  }
  const channels = ['dx', 'dy', 'sx', 'sy', 'rot'] as const
  for (const rigSlot of rig.slots) {
    const label = labelByPart.get(rigSlot.partId)
    if (!label) continue
    const sourceId = sourceByLabel[label]
    if (!sourceId || rigSlot.id === sourceId) continue
    const source = pose.slots[sourceId]
    if (!source) continue
    const target = pose.slots[rigSlot.id] ?? (pose.slots[rigSlot.id] = {})
    for (const channel of channels) {
      const value = source[channel]
      if (value !== undefined) target[channel] = value
    }
  }
}

export function buildPose(
  rig: PetRig,
  state: PetState,
  time: number,
  abstractLevel: number,
  parts?: PetPart[]
): Pose {
  const pose = emptyPose(rig)
  applyClip(rig, pose, state, time)
  syncFaceSlots(rig, pose, parts)
  // applyClip writes to the canonical face slots even when a rig has none;
  // drop those phantom entries so the pose only covers real slots.
  const slotIds = new Set(rig.slots.map((slot) => slot.id))
  for (const id of Object.keys(pose.slots)) {
    if (!slotIds.has(id)) delete pose.slots[id]
  }
  applyChaos(rig, pose, time, abstractLevel)
  return pose
}
