import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import path from 'node:path'
import { removeBackgroundBuffer } from '../src/main/backgroundRemoval'

describe('local ONNX background removal', () => {
  it('keeps the subject and removes a simple background', async () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
        <rect width="512" height="512" fill="#f7f2e8"/>
        <circle cx="256" cy="180" r="90" fill="#ef6f53"/>
        <rect x="190" y="250" width="132" height="170" rx="50" fill="#2f8f83"/>
        <rect x="130" y="280" width="50" height="120" rx="25" fill="#2f8f83"/>
        <rect x="332" y="280" width="50" height="120" rx="25" fill="#2f8f83"/>
      </svg>`
    const input = await sharp(Buffer.from(svg)).png().toBuffer()
    const output = await removeBackgroundBuffer(input, path.resolve('resources/models/u2netp.onnx'))
    const { data, info } = await sharp(output).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const alphaAt = (x: number, y: number) => data[(y * info.width + x) * 4 + 3]
    expect(alphaAt(20, 20)).toBeLessThan(40)
    expect(alphaAt(256, 180)).toBeGreaterThan(200)
    expect(alphaAt(256, 330)).toBeGreaterThan(200)
  }, 30000)
})
