import { describe, expect, it } from 'vitest'
import {
  ANIMATION_DURATIONS,
  buildPose,
  isOneShotState,
  type PetState
} from '../src/renderer/shared/animation'
import type { PetPart, PetRig } from '../src/shared/types'

const rig: PetRig = {
  version: 1,
  width: 320,
  height: 300,
  fitScore: 90,
  abstractLevel: 0,
  notes: [],
  bones: [
    { id: 'root', parent: null, x: 0, y: 0 },
    { id: 'torso', parent: 'root', x: 0, y: -90 },
    { id: 'head', parent: 'torso', x: 0, y: -70 },
    { id: 'armL', parent: 'torso', x: -40, y: -20 },
    { id: 'armR', parent: 'torso', x: 40, y: -20 },
    { id: 'legL', parent: 'root', x: -20, y: 0 },
    { id: 'legR', parent: 'root', x: 20, y: 0 }
  ],
  slots: [
    { id: 'slot-eyeL', bone: 'head', partId: 'eyeL', x: -12, y: -10, z: 1 },
    { id: 'slot-eyeR', bone: 'head', partId: 'eyeR', x: 12, y: -10, z: 1 },
    { id: 'slot-mouth', bone: 'head', partId: 'mouth', x: 0, y: 12, z: 1 }
  ]
}

const ALL_STATES: PetState[] = [
  'idle',
  'walk',
  'fall',
  'drag',
  'react',
  'sleep',
  'wave',
  'dance',
  'jump',
  'spin',
  'stretch',
  'curious',
  'sneeze'
]

function allNumbers(pose: ReturnType<typeof buildPose>): number[] {
  const values: number[] = []
  for (const group of [pose.bones, pose.slots]) {
    for (const entry of Object.values(group)) {
      for (const value of Object.values(entry)) {
        if (typeof value === 'number') values.push(value)
      }
    }
  }
  return values
}

describe('pet animation clips', () => {
  it('keeps every pose finite for all states and abstract levels', () => {
    for (const state of ALL_STATES) {
      for (const abstract of [0, 60, 100]) {
        for (const time of [0, 0.2, 0.55, 0.8, 1.5, 3.3]) {
          const pose = buildPose(rig, state, time, abstract)
          for (const value of allNumbers(pose)) {
            expect(Number.isFinite(value)).toBe(true)
          }
        }
      }
    }
  })

  it('animates the new one-shot tricks over time', () => {
    const tricks = ['wave', 'dance', 'jump', 'spin', 'stretch', 'curious', 'sneeze'] as const
    for (const trick of tricks) {
      expect(isOneShotState(trick)).toBe(true)
      expect(ANIMATION_DURATIONS[trick]).toBeGreaterThan(0)
      const early = buildPose(rig, trick, 0.25, 0)
      const late = buildPose(rig, trick, 0.7, 0)
      expect(JSON.stringify(early)).not.toBe(JSON.stringify(late))
    }
    expect(isOneShotState('idle')).toBe(false)
    expect(isOneShotState('walk')).toBe(false)
    expect(isOneShotState('sleep')).toBe(false)
  })

  it('lifts the screen-left arm with positive rotation and the screen-right arm with negative rotation', () => {
    const lifted: Array<[PetState, number]> = [
      ['fall', 0.3],
      ['react', 0.35],
      ['wave', 0.6],
      ['dance', 0.4],
      ['dance', 1.2],
      ['jump', ANIMATION_DURATIONS.jump / 2],
      ['spin', 0.5],
      ['stretch', ANIMATION_DURATIONS.stretch / 2],
      ['sneeze', 0.3]
    ]
    for (const [state, time] of lifted) {
      const pose = buildPose(rig, state, time, 0)
      expect(pose.bones.armL?.rot ?? 0, `${state}@${time} armL`).toBeGreaterThan(0.05)
      expect(pose.bones.armR?.rot ?? 0, `${state}@${time} armR`).toBeLessThan(-0.05)
    }
  })

  it('adds more chaos to bones and slots as abstract level rises', () => {
    const calm = buildPose(rig, 'idle', 1.3, 0)
    const wild = buildPose(rig, 'idle', 1.3, 100)
    expect(calm.slots['slot-eyeL']?.dx ?? 0).toBe(0)
    expect(Math.abs(wild.slots['slot-eyeL']?.dx ?? 0)).toBeGreaterThan(1)
    expect(Math.abs(wild.bones['head']?.dx ?? 0)).toBeGreaterThan(1)
  })

  it('animates manually sliced face parts by their label', () => {
    const slicedRig: PetRig = {
      ...rig,
      slots: [
        { id: 'slot-eyeL', bone: 'head', partId: 'part-eyeL', x: -12, y: -10, z: 1 },
        { id: 'slot-slice-eye', bone: 'head', partId: 'part-slice-eye', x: 12, y: -10, z: 2 },
        { id: 'slot-slice-mouth', bone: 'head', partId: 'part-slice-mouth', x: 0, y: 12, z: 3 }
      ]
    }
    const parts: PetPart[] = [
      { id: 'part-eyeL', label: 'eyeL', dataUrl: 'data:a', width: 10, height: 10 },
      { id: 'part-slice-eye', label: 'eyeR', dataUrl: 'data:b', width: 10, height: 10 },
      { id: 'part-slice-mouth', label: 'mouth', dataUrl: 'data:c', width: 20, height: 8 }
    ]
    const blink = buildPose(slicedRig, 'idle', 4.3, 0, parts)
    expect(blink.slots['slot-slice-eye'].sy).toBe(0.12)
    expect(blink.slots['slot-slice-eye'].sy).toBe(blink.slots['slot-eyeL'].sy)
    const react = buildPose(slicedRig, 'react', 0.35, 0, parts)
    expect(react.slots['slot-slice-mouth'].sy).toBeGreaterThan(1)
    expect(react.slots['slot-slice-mouth'].sy).toBeCloseTo(1.9, 5)
    // Phantom canonical slots are not left behind when the rig has no slot-mouth.
    expect(Object.keys(react.slots).sort()).toEqual(
      ['slot-eyeL', 'slot-slice-eye', 'slot-slice-mouth'].sort()
    )
  })
})
