import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'resources')
await mkdir(outDir, { recursive: true })

const iconSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#0b0b0b"/>
  <!-- torso -->
  <rect x="168" y="384" width="176" height="86" rx="18" fill="#fbfaf5"/>
  <rect x="232" y="408" width="48" height="42" rx="6" fill="#0b0b0b"/>
  <rect x="247" y="421" width="18" height="16" rx="3" fill="#fbfaf5"/>
  <!-- tuft -->
  <rect x="238" y="66" width="36" height="56" rx="8" fill="#fbfaf5"/>
  <!-- ears -->
  <rect x="128" y="88" width="72" height="104" rx="10" fill="#fbfaf5"/>
  <rect x="312" y="88" width="72" height="104" rx="10" fill="#fbfaf5"/>
  <!-- head -->
  <rect x="92" y="148" width="328" height="244" rx="30" fill="#fbfaf5"/>
  <!-- eyes -->
  <rect x="172" y="220" width="52" height="68" rx="12" fill="#0b0b0b"/>
  <rect x="288" y="220" width="52" height="68" rx="12" fill="#0b0b0b"/>
  <rect x="182" y="232" width="14" height="16" rx="2" fill="#fbfaf5"/>
  <rect x="298" y="232" width="14" height="16" rx="2" fill="#fbfaf5"/>
  <!-- mouth -->
  <path d="M196 322 L228 346 L256 320 L284 346 L316 322" fill="none" stroke="#0b0b0b" stroke-width="14" stroke-linejoin="miter" stroke-linecap="butt"/>
</svg>`

const traySvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <defs>
    <mask id="cut">
      <rect width="64" height="64" fill="white"/>
      <rect x="18" y="27" width="8" height="11" rx="1.5" fill="black"/>
      <rect x="38" y="27" width="8" height="11" rx="1.5" fill="black"/>
    </mask>
  </defs>
  <g mask="url(#cut)" fill="#000">
    <rect x="28" y="2" width="8" height="10" rx="2"/>
    <rect x="10" y="6" width="14" height="18" rx="3"/>
    <rect x="40" y="6" width="14" height="18" rx="3"/>
    <rect x="6" y="16" width="52" height="42" rx="7"/>
  </g>
</svg>`

await sharp(Buffer.from(iconSvg)).resize(512, 512).png().toFile(path.join(outDir, 'icon.png'))
await sharp(Buffer.from(traySvg)).resize(32, 32).png().toFile(path.join(outDir, 'trayTemplate.png'))
await sharp(Buffer.from(traySvg)).resize(64, 64).png().toFile(path.join(outDir, 'trayTemplate@2x.png'))

console.log('icons generated')
