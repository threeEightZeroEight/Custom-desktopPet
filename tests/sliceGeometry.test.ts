import { describe, expect, it } from 'vitest'
import {
  distanceBetween,
  isUsablePolygon,
  pointInPolygon,
  polygonArea,
  polygonBounds,
  polygonSignedArea
} from '../src/renderer/shared/sliceGeometry'

const square = [
  { x: 20, y: 30 },
  { x: 60, y: 30 },
  { x: 60, y: 70 },
  { x: 20, y: 70 }
]

describe('slice polygon geometry', () => {
  it('computes bounds clamped to the image and rounded outward', () => {
    expect(polygonBounds(square, 100, 100)).toEqual({ x: 20, y: 30, width: 40, height: 40 })
    const fractional = [
      { x: 10.4, y: 5.2 },
      { x: 30.7, y: 18.9 }
    ]
    expect(polygonBounds(fractional, 100, 100)).toEqual({ x: 10, y: 5, width: 21, height: 14 })
    expect(polygonBounds([{ x: -10, y: -5 }, { x: 200, y: 300 }], 100, 80)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 80
    })
    expect(polygonBounds([], 100, 100)).toBeNull()
  })

  it('computes area and winding', () => {
    expect(polygonArea(square)).toBe(1600)
    expect(polygonSignedArea(square)).toBe(1600)
    expect(polygonSignedArea([...square].reverse())).toBe(-1600)
    expect(polygonArea(square.slice(0, 2))).toBe(0)
  })

  it('tests whether a point is inside a polygon', () => {
    expect(pointInPolygon({ x: 40, y: 50 }, square)).toBe(true)
    expect(pointInPolygon({ x: 10, y: 50 }, square)).toBe(false)
    expect(pointInPolygon({ x: 40, y: 80 }, square)).toBe(false)
    expect(pointInPolygon({ x: 40, y: 50 }, square.slice(0, 2))).toBe(false)
  })

  it('rejects polygons that are too small or not closed', () => {
    expect(isUsablePolygon(square, 100, 100)).toBe(true)
    expect(isUsablePolygon(square.slice(0, 2), 100, 100)).toBe(false)
    const sliver = [
      { x: 10, y: 10 },
      { x: 40, y: 10 },
      { x: 40, y: 11 }
    ]
    expect(isUsablePolygon(sliver, 100, 100)).toBe(false)
    const tiny = [
      { x: 10, y: 10 },
      { x: 12, y: 10 },
      { x: 12, y: 12 }
    ]
    expect(isUsablePolygon(tiny, 100, 100)).toBe(false)
  })

  it('measures distances between points', () => {
    expect(distanceBetween({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5)
  })
})
