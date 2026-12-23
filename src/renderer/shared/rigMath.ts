export type Mat = [number, number, number, number, number, number]

export interface BonePose {
  dx?: number
  dy?: number
  rot?: number
  sx?: number
  sy?: number
}

export interface Pose {
  bones: Record<string, BonePose>
  slots: Record<string, BonePose>
}

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]

export function multiply(a: Mat, b: Mat): Mat {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5]
  ]
}

export function translation(x: number, y: number): Mat {
  return [1, 0, 0, 1, x, y]
}

export function rotation(radians: number): Mat {
  const c = Math.cos(radians)
  const s = Math.sin(radians)
  return [c, s, -s, c, 0, 0]
}

export function scaling(sx: number, sy: number): Mat {
  return [sx, 0, 0, sy, 0, 0]
}

export function applyMat(m: Mat, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}
