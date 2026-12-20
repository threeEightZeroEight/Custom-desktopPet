import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'resources')
await mkdir(outDir, { recursive: true })

const iconSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="120" fill="#ef6f53"/>
  <path d="M126 186 L142 84 L224 142 Z" fill="#fff4df"/>
  <path d="M386 186 L370 84 L288 142 Z" fill="#fff4df"/>
  <path d="M112 262 C112 160 192 112 256 112 C320 112 400 160 400 262 L400 356 C400 414 350 448 256 448 C162 448 112 414 112 356 Z" fill="#fff4df"/>
  <circle cx="198" cy="258" r="26" fill="#27211e"/>
  <circle cx="314" cy="258" r="26" fill="#27211e"/>
  <circle cx="206" cy="248" r="8" fill="#fff4df"/>
  <circle cx="322" cy="248" r="8" fill="#fff4df"/>
  <path d="M226 318 Q256 346 286 318" fill="none" stroke="#27211e" stroke-width="14" stroke-linecap="round"/>
  <path d="M256 352 L256 398" stroke="#ef6f53" stroke-width="10" stroke-linecap="round" stroke-dasharray="4 16"/>
  <path d="M168 364 L196 388 L224 372" fill="none" stroke="#ef6f53" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M288 372 L316 388 L344 364" fill="none" stroke="#ef6f53" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`

const traySvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <defs>
    <mask id="cut">
      <rect width="64" height="64" fill="white"/>
      <circle cx="23" cy="34" r="4" fill="black"/>
      <circle cx="41" cy="34" r="4" fill="black"/>
    </mask>
  </defs>
  <g mask="url(#cut)" fill="#000">
    <path d="M10 25 L12 9 L23 18 Z"/>
    <path d="M54 25 L52 9 L41 18 Z"/>
    <path d="M8 36 C8 22 18 16 32 16 C46 16 56 22 56 36 L56 45 C56 53 47 57 32 57 C17 57 8 53 8 45 Z"/>
  </g>
</svg>`

await sharp(Buffer.from(iconSvg)).resize(512, 512).png().toFile(path.join(outDir, 'icon.png'))
await sharp(Buffer.from(traySvg)).resize(32, 32).png().toFile(path.join(outDir, 'trayTemplate.png'))
await sharp(Buffer.from(traySvg)).resize(64, 64).png().toFile(path.join(outDir, 'trayTemplate@2x.png'))

console.log('icons generated')
