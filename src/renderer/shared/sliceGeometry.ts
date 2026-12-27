import type { Rect } from './imagePipeline'

export interface Point {
  x: number
  y: number
}

export const MIN_SLICE_SIZE = 4

/** Axis-aligned bounding box of a polygon, clamped to the image and rounded outward. */
export function polygonBounds(points: Point[], width: number, height: number): Rect | null {
  if (points.length === 0) return null
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const point of points) {
    if (point.x < minX) minX = point.x
    if (point.y < minY) minY = point.y
    if (point.x > maxX) maxX = point.x
    if (point.y > maxY) maxY = point.y
  }
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(minX)))
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(minY)))
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil(maxX)))
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil(maxY)))
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** Signed area of a polygon (shoelace formula). */
export function polygonSignedArea(points: Point[]): number {
  if (points.length < 3) return 0
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    sum += a.x * b.y - b.x * a.y
  }
  return sum / 2
}

export function polygonArea(points: Point[]): number {
  return Math.abs(polygonSignedArea(points))
}

/** Even-odd point-in-polygon test. */
export function pointInPolygon(point: Point, polygon: Point[]): boolean {
  if (polygon.length < 3) return false
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]
    const b = polygon[j]
    const crosses = a.y > point.y !== b.y > point.y
    if (crosses && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside
    }
  }
  return inside
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** Whether a closed polygon can be cut out: enough points, real area, usable bbox. */
export function isUsablePolygon(points: Point[], width: number, height: number): boolean {
  if (points.length < 3) return false
  const bounds = polygonBounds(points, width, height)
  if (!bounds || bounds.width < MIN_SLICE_SIZE || bounds.height < MIN_SLICE_SIZE) return false
  return polygonArea(points) >= 12
}
