import { DEFAULT_PET_SETTINGS } from '../../shared/constants'
import type { PetAnimation, PetEnergy, PetPack, PetSettings } from '../../shared/types'
import { ANIMATION_DURATIONS, buildPose, isOneShotState, type PetState } from '../shared/animation'
import { createDefaultPack } from '../shared/imagePipeline'
import { drawRig, loadPartImages } from '../shared/rigRuntime'

const canvas = document.getElementById('pet-canvas') as HTMLCanvasElement
const ctx = canvas.getContext('2d')
const bubble = document.getElementById('bubble') as HTMLDivElement
const dropHint = document.getElementById('drop-hint') as HTMLDivElement

if (!ctx) throw new Error('无法创建宠物画布')

let viewWidth = window.innerWidth
let viewHeight = window.innerHeight
let dpr = Math.min(window.devicePixelRatio || 1, 2)
let actor: PetActor | null = null
let loadToken = 0
let dragging = false
let interactive = false
let bubbleTimer: number | undefined
let petSettings: PetSettings = { ...DEFAULT_PET_SETTINGS }

const ENERGY_PROFILE: Record<PetEnergy, { speed: number; walk: number; sleep: number; trick: number; rest: number }> = {
  calm: { speed: 60, walk: 0.42, sleep: 0.3, trick: 0.08, rest: 1.5 },
  normal: { speed: 86, walk: 0.5, sleep: 0.12, trick: 0.22, rest: 1 },
  playful: { speed: 112, walk: 0.44, sleep: 0.04, trick: 0.42, rest: 0.65 }
}

const ENERGY_LINES: Record<PetEnergy, string> = {
  calm: '安静模式。',
  normal: '正常模式。',
  playful: '活泼模式！'
}

const TRICKS: PetAnimation[] = [
  'wave',
  'wave',
  'curious',
  'curious',
  'jump',
  'jump',
  'sneeze',
  'spin',
  'dance',
  'stretch'
]

const CLICK_LINES = [
  '摸头可以，别揪脸。',
  '在呢在呢。',
  '今天也很抽象。',
  '再点就要收费了。',
  '别戳了，骨头是拼的。',
  '嗨。'
]

const DRAG_LINES = ['放我下来！', '拎哪儿去？', '晕了晕了。', '轻点，骨头是拼的。']

function pickOne<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)]
}

class PetActor {
  pack: PetPack
  images: Map<string, HTMLImageElement>
  x: number
  y: number
  vx = 0
  vy = 0
  facing = 1
  state: PetState = 'idle'
  stateTime = 0
  clock = 0
  baseScale: number
  scale: number
  floorY: number
  boundsWidth: number
  boundsHeight: number
  settings: PetSettings
  nextDecision = 1.2
  targetX: number
  dragOffset = { x: 0, y: 0 }

  constructor(
    pack: PetPack,
    images: Map<string, HTMLImageElement>,
    width: number,
    height: number,
    settings: PetSettings
  ) {
    this.pack = pack
    this.images = images
    this.settings = { ...settings }
    this.boundsWidth = width
    this.boundsHeight = height
    this.baseScale = Math.min(0.95, Math.max(0.7, height / 1050))
    this.scale = this.baseScale * this.settings.size
    this.floorY = height - 28
    this.x = width * 0.68
    this.y = this.floorY
    this.targetX = this.x
  }

  get petHeight(): number {
    return 300 * this.scale
  }

  get hitRect(): { left: number; right: number; top: number; bottom: number } {
    const half = 118 * this.scale
    return {
      left: this.x - half,
      right: this.x + half,
      top: this.y - this.petHeight - 16,
      bottom: this.y + 12
    }
  }

  setBounds(width: number, height: number): void {
    this.boundsWidth = width
    this.boundsHeight = height
    this.baseScale = Math.min(0.95, Math.max(0.7, height / 1050))
    this.scale = this.baseScale * this.settings.size
    this.floorY = height - 28
    this.x = Math.max(60 * this.scale, Math.min(width - 60 * this.scale, this.x))
    this.y = Math.min(this.y, this.floorY)
  }

  reset(): void {
    this.x = this.boundsWidth * 0.68
    this.y = this.floorY
    this.vx = 0
    this.vy = 0
    this.facing = 1
    this.state = 'idle'
    this.stateTime = 0
    this.nextDecision = 1.2
  }

  applySettings(next: PetSettings): void {
    this.settings = { ...next }
    this.scale = this.baseScale * next.size
    this.x = Math.max(60 * this.scale, Math.min(this.boundsWidth - 60 * this.scale, this.x))
    this.y = Math.min(this.y, this.floorY)
    if (!next.autoWander && this.state === 'walk') {
      this.state = 'idle'
      this.stateTime = 0
    }
    if (!next.allowSleep && this.state === 'sleep') {
      this.play('stretch')
    }
  }

  play(animation: PetAnimation | 'react'): void {
    this.state = animation
    this.stateTime = 0
    this.vx = 0
    this.vy = 0
  }

  startDrag(pointerX: number, pointerY: number): void {
    this.state = 'drag'
    this.stateTime = 0
    this.vx = 0
    this.vy = 0
    this.dragOffset.x = this.x - pointerX
    this.dragOffset.y = this.y - pointerY
  }

  dragTo(pointerX: number, pointerY: number): void {
    const margin = 46 * this.scale
    this.x = Math.max(margin, Math.min(this.boundsWidth - margin, pointerX + this.dragOffset.x))
    this.y = Math.max(90 * this.scale, Math.min(this.floorY, pointerY + this.dragOffset.y))
  }

  endDrag(): void {
    this.state = 'fall'
    this.stateTime = 0
    this.vy = 0
    this.vx = 0
  }

  private decide(): void {
    const profile = ENERGY_PROFILE[this.settings.energy]
    const sleepChance = this.settings.allowSleep ? profile.sleep : 0
    const roll = Math.random()
    if (roll < profile.walk) {
      const reach = Math.min(520, this.boundsWidth * 0.42)
      let target = this.x + (Math.random() * 2 - 1) * reach
      const margin = 70 * this.scale
      target = Math.max(margin, Math.min(this.boundsWidth - margin, target))
      if (Math.abs(target - this.x) < 40) {
        target = this.x > this.boundsWidth / 2 ? margin : this.boundsWidth - margin
      }
      this.targetX = target
      this.facing = target >= this.x ? 1 : -1
      this.state = 'walk'
      this.stateTime = 0
    } else if (roll < profile.walk + sleepChance) {
      this.state = 'sleep'
      this.stateTime = 0
    } else if (roll < profile.walk + sleepChance + profile.trick) {
      this.play(pickOne(TRICKS))
    } else {
      this.state = 'idle'
      this.stateTime = 0
      this.nextDecision = (1.0 + Math.random() * 2.0) * profile.rest
    }
  }

  update(dt: number): void {
    this.clock += dt
    this.stateTime += dt
    if (this.state === 'drag') return

    if (this.state === 'fall') {
      this.vy += 1500 * dt
      this.x += this.vx * dt
      this.y += this.vy * dt
      const margin = 40 * this.scale
      if (this.x < margin) {
        this.x = margin
        this.vx = Math.abs(this.vx) * 0.35
      }
      if (this.x > this.boundsWidth - margin) {
        this.x = this.boundsWidth - margin
        this.vx = -Math.abs(this.vx) * 0.35
      }
      if (this.y >= this.floorY) {
        this.y = this.floorY
        if (Math.abs(this.vy) > 240) {
          this.vy = -this.vy * 0.32
          this.vx *= 0.6
        } else {
          this.vy = 0
          this.vx = 0
          this.state = 'idle'
          this.stateTime = 0
          this.nextDecision = 1.2 + Math.random() * 2.2
        }
      }
      return
    }

    if (isOneShotState(this.state)) {
      const duration = ANIMATION_DURATIONS[this.state as PetAnimation | 'react'] ?? 2
      if (this.stateTime > duration) {
        this.state = 'idle'
        this.stateTime = 0
        this.nextDecision =
          (0.8 + Math.random() * 1.8) * ENERGY_PROFILE[this.settings.energy].rest
      }
      return
    }

    if (this.state === 'sleep') {
      if (this.stateTime > 6 + Math.random() * 4) {
        this.play('stretch')
      }
      return
    }

    if (this.state === 'walk') {
      if (!this.settings.autoWander) {
        this.state = 'idle'
        this.stateTime = 0
        return
      }
      const delta = this.targetX - this.x
      if (Math.abs(delta) <= 6) {
        this.x = this.targetX
        this.state = 'idle'
        this.stateTime = 0
        this.nextDecision =
          (0.8 + Math.random() * 2.0) * ENERGY_PROFILE[this.settings.energy].rest
        return
      }
      const direction = Math.sign(delta)
      this.facing = direction
      this.x += direction * ENERGY_PROFILE[this.settings.energy].speed * dt
      return
    }

    if (this.state === 'idle' && this.settings.autoWander && this.stateTime > this.nextDecision) {
      this.decide()
    }
  }

  draw(context: CanvasRenderingContext2D): void {
    const pose = buildPose(
      this.pack.rig,
      this.state,
      isOneShotState(this.state) ? this.stateTime : this.clock,
      this.pack.rig.abstractLevel
    )
    context.save()
    context.translate(this.x, this.y)
    context.scale(this.scale * this.facing, this.scale)
    drawRig(context, this.pack, this.images, pose)
    context.restore()
  }
}

function setInteractive(value: boolean): void {
  if (interactive === value) return
  interactive = value
  window.petApi.setInteractive(value)
}

function isOverPet(x: number, y: number): boolean {
  if (!actor) return false
  const rect = actor.hitRect
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

function showBubble(text: string, duration = 4200): void {
  bubble.textContent = text
  bubble.classList.remove('hidden')
  if (bubbleTimer) window.clearTimeout(bubbleTimer)
  bubbleTimer = window.setTimeout(() => bubble.classList.add('hidden'), duration)
}

function positionBubble(): void {
  if (!actor || bubble.classList.contains('hidden')) return
  bubble.style.left = `${Math.max(120, Math.min(viewWidth - 120, actor.x))}px`
  bubble.style.top = `${Math.max(72, actor.y - actor.petHeight - 12)}px`
}

function resize(): void {
  viewWidth = window.innerWidth
  viewHeight = window.innerHeight
  dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.round(viewWidth * dpr)
  canvas.height = Math.round(viewHeight * dpr)
  canvas.style.width = `${viewWidth}px`
  canvas.style.height = `${viewHeight}px`
  actor?.setBounds(viewWidth, viewHeight)
}

async function loadPack(pack: PetPack): Promise<void> {
  const token = ++loadToken
  const images = await loadPartImages(pack)
  if (token !== loadToken) return
  actor = new PetActor(pack, images, viewWidth, viewHeight, petSettings)
  dragging = false
  pendingDrag = null
  setInteractive(false)
}

let pendingDrag: { pointerId: number; startX: number; startY: number } | null = null
let lastDragLine = 0

window.addEventListener('resize', resize)
resize()

window.addEventListener('pointermove', (event) => {
  if (dragging && actor) {
    actor.dragTo(event.clientX, event.clientY)
    return
  }
  if (pendingDrag && actor && event.pointerId === pendingDrag.pointerId) {
    const distance = Math.hypot(event.clientX - pendingDrag.startX, event.clientY - pendingDrag.startY)
    if (distance > 7) {
      const start = pendingDrag
      pendingDrag = null
      dragging = true
      actor.startDrag(start.startX, start.startY)
      setInteractive(true)
      const now = performance.now()
      if (now - lastDragLine > 6000) {
        lastDragLine = now
        showBubble(pickOne(DRAG_LINES), 2200)
      }
      actor.dragTo(event.clientX, event.clientY)
    }
    return
  }
  setInteractive(isOverPet(event.clientX, event.clientY))
})

window.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !actor) return
  if (!isOverPet(event.clientX, event.clientY)) return
  pendingDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY }
  setInteractive(true)
  event.preventDefault()
})

function handlePetClick(): void {
  if (!actor) return
  actor.play(pickOne(['wave', 'jump', 'curious', 'spin']))
  showBubble(pickOne(CLICK_LINES), 2600)
}

function finishPointer(event: PointerEvent): void {
  if (dragging && actor) {
    dragging = false
    actor.endDrag()
    setInteractive(isOverPet(event.clientX, event.clientY))
    return
  }
  if (pendingDrag && event.pointerId === pendingDrag.pointerId) {
    pendingDrag = null
    if (actor && isOverPet(event.clientX, event.clientY)) handlePetClick()
    setInteractive(isOverPet(event.clientX, event.clientY))
  }
}

window.addEventListener('pointerup', finishPointer)
window.addEventListener('pointercancel', finishPointer)

window.addEventListener('dblclick', (event) => {
  if (isOverPet(event.clientX, event.clientY)) window.petApi.openStudio()
})

window.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  if (isOverPet(event.clientX, event.clientY)) window.petApi.showPetMenu()
})

window.addEventListener('dragover', (event) => {
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  dropHint.classList.remove('hidden')
})

window.addEventListener('dragleave', () => {
  dropHint.classList.add('hidden')
})

window.addEventListener('drop', async (event) => {
  event.preventDefault()
  dropHint.classList.add('hidden')
  const file = event.dataTransfer?.files?.[0]
  if (!file || !actor) return
  const filePath = window.petApi.getPathForFile(file)
  if (!filePath) {
    showBubble('这个文件我叼不住，换个本地文件试试')
    return
  }
  const result = await window.petApi.importDroppedFile(filePath)
  if (result.ok) {
    showBubble(`叼走了「${result.fileName ?? '文件'}」→ 宠物窝（右键可撤销）`)
    actor.play('dance')
  } else {
    showBubble(`咬不动：${result.error ?? '未知原因'}`)
    actor.play('sneeze')
  }
})

window.petApi.onPetUpdated((pack) => {
  if (pack) void loadPack(pack)
})

window.petApi.onPetCommand((command) => {
  if (!actor) return
  if (command.type === 'reset') {
    actor.reset()
    showBubble('回家了。')
  } else if (command.type === 'toggle-wander') {
    const next = { ...petSettings, autoWander: !petSettings.autoWander }
    petSettings = next
    actor.applySettings(next)
    showBubble(next.autoWander ? '继续游荡。' : '原地待命。')
    void window.petApi.updatePetSettings({ autoWander: next.autoWander })
  } else if (command.type === 'settings') {
    const prev = petSettings
    petSettings = { ...command.settings }
    actor.applySettings(petSettings)
    if (prev.autoWander !== petSettings.autoWander) {
      showBubble(petSettings.autoWander ? '继续游荡。' : '原地待命。')
    } else if (prev.energy !== petSettings.energy) {
      showBubble(ENERGY_LINES[petSettings.energy])
    }
  } else if (command.type === 'react') {
    actor.play('react')
  } else if (command.type === 'play') {
    actor.play(command.animation)
  } else if (command.type === 'toast') {
    showBubble(command.text)
  }
})

void (async () => {
  try {
    petSettings = await window.petApi.getPetSettings()
  } catch {
    petSettings = { ...DEFAULT_PET_SETTINGS }
  }
  const active = await window.petApi.getActivePet()
  if (active) await loadPack(active)
  else await loadPack(createDefaultPack())
})()

let lastTime = performance.now()
function frame(now: number): void {
  const dt = Math.min(0.05, (now - lastTime) / 1000)
  lastTime = now
  ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx!.clearRect(0, 0, viewWidth, viewHeight)
  if (actor) {
    actor.update(dt)
    actor.draw(ctx!)
    positionBubble()
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
