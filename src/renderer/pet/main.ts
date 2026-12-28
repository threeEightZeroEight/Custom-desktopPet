import { DEFAULT_PET_SETTINGS } from '../../shared/constants'
import { translate, type MessageKey } from '../../shared/i18n'
import type {
  Language,
  PetAnimation,
  PetEnergy,
  PetGame,
  PetPack,
  PetSettings
} from '../../shared/types'
import { ANIMATION_DURATIONS, buildPose, isOneShotState, type PetState } from '../shared/animation'
import { createDefaultPack } from '../shared/imagePipeline'
import { drawRig, loadPartImages } from '../shared/rigRuntime'

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing element: ${id}`)
  return node as T
}

const canvas = byId<HTMLCanvasElement>('pet-canvas')
const ctx = canvas.getContext('2d')
const bubble = byId<HTMLDivElement>('bubble')
const dropHint = byId<HTMLDivElement>('drop-hint')

const gameLayer = byId<HTMLDivElement>('game-layer')
const gameHud = byId<HTMLDivElement>('game-hud')
const gameTitleEl = byId<HTMLSpanElement>('game-title')
const gameScoreEl = byId<HTMLSpanElement>('game-score')
const gameTimeEl = byId<HTMLSpanElement>('game-time')
const gameExitBtn = byId<HTMLButtonElement>('game-exit')
const gameHintEl = byId<HTMLDivElement>('game-hint')

const rpsPanel = byId<HTMLDivElement>('rps-panel')
const rpsTitle = byId<HTMLHeadingElement>('rps-title')
const rpsClose = byId<HTMLButtonElement>('rps-close')
const rpsScore = byId<HTMLDivElement>('rps-score')
const rpsYouLabel = byId<HTMLSpanElement>('rps-you-label')
const rpsPetLabel = byId<HTMLSpanElement>('rps-pet-label')
const rpsYouHand = byId<HTMLSpanElement>('rps-you-hand')
const rpsPetHand = byId<HTMLSpanElement>('rps-pet-hand')
const rpsResult = byId<HTMLDivElement>('rps-result')
const rpsRule = byId<HTMLDivElement>('rps-rule')
const rpsButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.rps-btn'))

const gameResult = byId<HTMLDivElement>('game-result')
const gameResultTitle = byId<HTMLHeadingElement>('game-result-title')
const gameResultScore = byId<HTMLParagraphElement>('game-result-score')
const gameResultBest = byId<HTMLParagraphElement>('game-result-best')
const gameAgainBtn = byId<HTMLButtonElement>('game-again')
const gameQuitBtn = byId<HTMLButtonElement>('game-quit')
const gameResultTip = byId<HTMLParagraphElement>('game-result-tip')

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
let lang: Language = petSettings.language
let cursorX = viewWidth / 2
let cursorY = viewHeight / 2
let lastMischiefAt = 0
let steal: { phase: 'chase' | 'carry' | 'return'; timer: number; targetX: number } | null = null
let inGame = false
let activeGame: ArcadeState | null = null
let gameResultKind: PetGame | null = null
let lastHudText = ''
let resultTimer: number | undefined
const RESULT_AUTO_EXIT_MS = 12000

function tr(key: MessageKey, vars?: Record<string, string | number>): string {
  return translate(lang, key, vars)
}

const ENERGY_PROFILE: Record<PetEnergy, { speed: number; walk: number; sleep: number; trick: number; rest: number }> = {
  calm: { speed: 60, walk: 0.42, sleep: 0.3, trick: 0.08, rest: 1.5 },
  normal: { speed: 86, walk: 0.5, sleep: 0.12, trick: 0.22, rest: 1 },
  playful: { speed: 112, walk: 0.44, sleep: 0.04, trick: 0.42, rest: 0.65 }
}

const CLICK_LINE_KEYS: MessageKey[] = [
  'pet.click.1',
  'pet.click.2',
  'pet.click.3',
  'pet.click.4',
  'pet.click.5',
  'pet.click.6'
]

const DRAG_LINE_KEYS: MessageKey[] = ['pet.drag.1', 'pet.drag.2', 'pet.drag.3', 'pet.drag.4']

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
  speedOverride: number | null = null
  externalControl = false
  pendingMischief = false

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
    if (!next.autoWander && !this.externalControl && this.state === 'walk') {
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
    if (
      this.settings.mischief &&
      this.settings.energy !== 'calm' &&
      performance.now() - lastMischiefAt > 45000 &&
      Math.random() < (this.settings.energy === 'playful' ? 0.16 : 0.07)
    ) {
      this.pendingMischief = true
      this.state = 'idle'
      this.stateTime = 0
      this.nextDecision = 2
      return
    }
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
      if (!this.settings.autoWander && !this.externalControl) {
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
      const speed = this.speedOverride ?? ENERGY_PROFILE[this.settings.energy].speed
      this.x += direction * speed * dt
      return
    }

    if (
      this.state === 'idle' &&
      this.settings.autoWander &&
      !this.externalControl &&
      this.stateTime > this.nextDecision
    ) {
      this.decide()
    }
  }

  draw(context: CanvasRenderingContext2D): void {
    const pose = buildPose(
      this.pack.rig,
      this.state,
      isOneShotState(this.state) ? this.stateTime : this.clock,
      this.pack.rig.abstractLevel,
      this.pack.parts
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

function hideBubble(): void {
  if (bubbleTimer) window.clearTimeout(bubbleTimer)
  bubble.classList.add('hidden')
}

function positionBubble(): void {
  if (!actor || bubble.classList.contains('hidden')) return
  bubble.style.left = `${Math.max(120, Math.min(viewWidth - 120, actor.x))}px`
  bubble.style.top = `${Math.max(72, actor.y - actor.petHeight - 12)}px`
}

function applyLanguage(next: Language): void {
  lang = next
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  dropHint.textContent = tr('pet.dropHint')
  gameExitBtn.textContent = tr('game.exit')
  if (activeGame?.kind === 'rps') renderRps()
  if (activeGame?.kind === 'catch' || activeGame?.kind === 'teaser') {
    gameTitleEl.textContent = tr(activeGame.kind === 'catch' ? 'game.catch.name' : 'game.teaser.name')
    gameHintEl.textContent = tr(activeGame.kind === 'catch' ? 'game.catch.hint' : 'game.teaser.hint')
  }
  if (!gameResult.classList.contains('hidden')) {
    gameAgainBtn.textContent = tr('game.again')
    gameQuitBtn.textContent = tr('game.exit')
    gameResultTip.textContent = tr('game.resultTip')
  }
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
  if (inGame) exitGame()
  if (steal) stopCursorSteal(false)
  const token = ++loadToken
  const images = await loadPartImages(pack)
  if (token !== loadToken) return
  actor = new PetActor(pack, images, viewWidth, viewHeight, petSettings)
  dragging = false
  pendingDrag = null
  setInteractive(false)
}

/* ---------- 偷光标 ---------- */

function startCursorSteal(): void {
  if (!actor || steal || inGame || dragging) return
  lastMischiefAt = performance.now()
  const margin = 70 * actor.scale
  const targetX = Math.max(margin, Math.min(viewWidth - margin, cursorX))
  steal = { phase: 'chase', timer: 0, targetX }
  actor.externalControl = true
  actor.speedOverride = 190
  actor.state = 'walk'
  actor.stateTime = 0
  actor.targetX = targetX
  actor.facing = targetX >= actor.x ? 1 : -1
  showBubble(tr('pet.stealNotice'), 900)
}

function stopCursorSteal(caught: boolean): void {
  if (!steal) return
  document.body.classList.remove('cursor-hidden')
  setInteractive(false)
  if (actor) {
    actor.externalControl = false
    actor.speedOverride = null
    actor.pendingMischief = false
    actor.state = 'idle'
    actor.stateTime = 0
    actor.nextDecision = 1.5
  }
  if (caught) showBubble(tr('pet.stealCaught'), 1800)
  steal = null
}

function startCursorCarry(): void {
  if (!steal || !actor) return
  steal.phase = 'carry'
  steal.timer = 0
  const margin = 110 * actor.scale
  steal.targetX = cursorX > viewWidth / 2 ? margin : viewWidth - margin
  document.body.classList.add('cursor-hidden')
  setInteractive(true)
  actor.speedOverride = 235
  actor.play('jump')
  showBubble(tr('pet.stealStart'), 1800)
}

function startCursorReturn(): void {
  if (!steal || !actor) return
  steal.phase = 'return'
  steal.timer = 0
  document.body.classList.remove('cursor-hidden')
  setInteractive(false)
  actor.speedOverride = null
  actor.state = 'idle'
  actor.stateTime = 0
  actor.facing = cursorX < actor.x ? -1 : 1
  showBubble(tr('pet.stealBack'), 1600)
}

function updateSteal(dt: number): void {
  if (!steal || !actor) return
  steal.timer += dt
  if (steal.phase === 'chase') {
    const margin = 70 * actor.scale
    const targetX = Math.max(margin, Math.min(viewWidth - margin, cursorX))
    if (!isOneShotState(actor.state)) {
      actor.state = 'walk'
      actor.stateTime = 0
      actor.targetX = targetX
      actor.facing = targetX >= actor.x ? 1 : -1
      actor.speedOverride = 190
    }
    if (Math.abs(actor.x - cursorX) < 85 * actor.scale || steal.timer > 3.4) {
      startCursorCarry()
    }
  } else if (steal.phase === 'carry') {
    if (isOneShotState(actor.state)) return
    actor.state = 'walk'
    actor.targetX = steal.targetX
    actor.facing = steal.targetX >= actor.x ? 1 : -1
    actor.speedOverride = 235
    if (Math.abs(actor.x - steal.targetX) < 10 || steal.timer > 2.8) {
      startCursorReturn()
    }
  } else if (steal.timer > 1.35) {
    if (actor) {
      actor.externalControl = false
      actor.speedOverride = null
      actor.pendingMischief = false
      actor.nextDecision = 1.6
    }
    steal = null
  }
}

function drawStolenCursor(context: CanvasRenderingContext2D): void {
  if (!actor || !steal || steal.phase !== 'carry') return
  const s = actor.scale * 30
  const mx = actor.x + actor.facing * 48 * actor.scale
  const my = actor.y - actor.petHeight * 0.6 + Math.sin(actor.clock * 10) * 3
  context.save()
  context.translate(mx, my)
  context.rotate(actor.facing * -0.25 + Math.sin(actor.clock * 8) * 0.08)
  context.scale(s, s)
  context.beginPath()
  context.moveTo(0, 0)
  context.lineTo(0, 1)
  context.lineTo(0.26, 0.76)
  context.lineTo(0.44, 1.12)
  context.lineTo(0.63, 1.03)
  context.lineTo(0.45, 0.68)
  context.lineTo(0.8, 0.68)
  context.closePath()
  context.fillStyle = '#ffffff'
  context.fill()
  context.lineWidth = 0.1
  context.lineJoin = 'round'
  context.strokeStyle = '#050505'
  context.stroke()
  context.restore()
}

/* ---------- 小游戏 ---------- */

interface FallingFile {
  x: number
  y: number
  vy: number
  rot: number
  kind: number
  done?: boolean
}

type ArcadeState =
  | {
      kind: 'catch'
      score: number
      timeLeft: number
      spawnTimer: number
      items: FallingFile[]
      best: number
    }
  | {
      kind: 'teaser'
      score: number
      timeLeft: number
      toyX: number
      toyY: number
      cooldown: number
      toyHidden: number
      best: number
    }
  | {
      kind: 'rps'
      you: number
      pet: number
      over: boolean
      locked: boolean
      youHand: string
      petHand: string
    }

type RpsMove = 'rock' | 'paper' | 'scissors'

const RPS_EMOJI: Record<RpsMove, string> = { rock: '✊', paper: '✋', scissors: '✌️' }

function readBest(key: string): number {
  try {
    return Number(localStorage.getItem(key) ?? '0') || 0
  } catch {
    return 0
  }
}

function writeBest(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // Storage may be unavailable; best scores are optional.
  }
}

function startGame(kind: PetGame): void {
  if (!actor) return
  if (inGame) exitGame()
  if (steal) stopCursorSteal(false)
  hideBubble()
  inGame = true
  activeGame = null
  gameResultKind = null
  lastHudText = ''
  clearResultTimer()
  gameLayer.classList.remove('hidden')
  gameExitBtn.textContent = tr('game.exit')
  gameHud.classList.add('hidden')
  gameHintEl.classList.add('hidden')
  rpsPanel.classList.add('hidden')
  gameResult.classList.add('hidden')
  setInteractive(true)
  actor.externalControl = true
  actor.speedOverride = null
  actor.vx = 0
  actor.vy = 0
  actor.state = 'idle'
  actor.stateTime = 0
  actor.y = actor.floorY

  if (kind === 'rps') {
    activeGame = {
      kind: 'rps',
      you: 0,
      pet: 0,
      over: false,
      locked: false,
      youHand: '?',
      petHand: '?'
    }
    rpsPanel.classList.remove('hidden')
    renderRps()
    showBubble(tr('game.rps.prompt'), 1600)
    return
  }

  if (kind === 'catch') {
    activeGame = {
      kind: 'catch',
      score: 0,
      timeLeft: 20,
      spawnTimer: 0.3,
      items: [],
      best: readBest('petstitch.catch.best')
    }
    actor.x = viewWidth / 2
    actor.facing = 1
    gameTitleEl.textContent = tr('game.catch.name')
    gameHintEl.textContent = tr('game.catch.hint')
    gameHud.classList.remove('hidden')
    gameHintEl.classList.remove('hidden')
    showBubble(tr('game.catch.hint'), 2200)
  } else {
    activeGame = {
      kind: 'teaser',
      score: 0,
      timeLeft: 15,
      toyX: cursorX,
      toyY: cursorY,
      cooldown: 0,
      toyHidden: 0,
      best: readBest('petstitch.teaser.best')
    }
    gameTitleEl.textContent = tr('game.teaser.name')
    gameHintEl.textContent = tr('game.teaser.hint')
    gameHud.classList.remove('hidden')
    gameHintEl.classList.remove('hidden')
    showBubble(tr('game.teaser.start'), 1800)
  }
  updateHud(true)
}

function clearResultTimer(): void {
  if (resultTimer) window.clearTimeout(resultTimer)
  resultTimer = undefined
}

function scheduleResultExit(): void {
  clearResultTimer()
  resultTimer = window.setTimeout(() => {
    if (inGame && gameResultKind) exitGame()
  }, RESULT_AUTO_EXIT_MS)
}

function exitGame(): void {
  if (!inGame) return
  clearResultTimer()
  inGame = false
  activeGame = null
  gameResultKind = null
  gameLayer.classList.add('hidden')
  gameHud.classList.add('hidden')
  gameHintEl.classList.add('hidden')
  rpsPanel.classList.add('hidden')
  gameResult.classList.add('hidden')
  setInteractive(false)
  if (actor) {
    actor.externalControl = false
    actor.speedOverride = null
    actor.state = 'idle'
    actor.stateTime = 0
    actor.nextDecision = 1.5
    actor.y = actor.floorY
    actor.x = Math.max(60 * actor.scale, Math.min(viewWidth - 60 * actor.scale, actor.x))
  }
}

function updateHud(force = false): void {
  if (!activeGame || (activeGame.kind !== 'catch' && activeGame.kind !== 'teaser')) return
  const scoreText =
    activeGame.kind === 'catch'
      ? tr('game.catch.score', { score: activeGame.score })
      : tr('game.teaser.score', { score: activeGame.score })
  const timeText = `${Math.max(0, Math.ceil(activeGame.timeLeft))}s`
  const combined = `${scoreText}|${timeText}`
  if (!force && combined === lastHudText) return
  lastHudText = combined
  gameScoreEl.textContent = scoreText
  gameTimeEl.textContent = timeText
}

function finishArcadeGame(game: Extract<ArcadeState, { kind: 'catch' | 'teaser' }>): void {
  if (!actor) return
  const kind = game.kind
  const storageKey = kind === 'catch' ? 'petstitch.catch.best' : 'petstitch.teaser.best'
  const best = Math.max(game.best, game.score)
  writeBest(storageKey, best)
  activeGame = null
  gameResultKind = kind
  gameHud.classList.add('hidden')
  gameHintEl.classList.add('hidden')
  gameResultTitle.textContent = tr(
    kind === 'catch' ? 'game.catch.resultTitle' : 'game.teaser.resultTitle'
  )
  gameResultScore.textContent = tr(
    kind === 'catch' ? 'game.catch.resultScore' : 'game.teaser.resultScore',
    { score: game.score }
  )
  gameResultBest.textContent = tr(kind === 'catch' ? 'game.catch.best' : 'game.teaser.best', { best })
  gameAgainBtn.textContent = tr('game.again')
  gameQuitBtn.textContent = tr('game.exit')
  gameResultTip.textContent = tr('game.resultTip')
  gameResult.classList.remove('hidden')
  scheduleResultExit()
  actor.externalControl = true
  actor.speedOverride = null
  actor.state = 'idle'
  actor.stateTime = 0
  hideBubble()
}

function updateGame(dt: number): void {
  if (!activeGame || !actor) return
  if (activeGame.kind === 'catch') {
    const g = activeGame
    g.timeLeft -= dt
    if (g.timeLeft <= 0) {
      finishArcadeGame(g)
      return
    }
    g.spawnTimer -= dt
    if (g.spawnTimer <= 0) {
      const elapsed = 20 - g.timeLeft
      const interval = Math.max(0.38, 0.78 - elapsed * 0.018)
      g.spawnTimer = interval * (0.75 + Math.random() * 0.5)
      g.items.push({
        x: 70 + Math.random() * Math.max(1, viewWidth - 140),
        y: -40,
        vy: 210 + elapsed * 10 + Math.random() * 60,
        rot: (Math.random() - 0.5) * 0.5,
        kind: Math.floor(Math.random() * 3)
      })
    }
    const margin = 50 * actor.scale
    const targetX = Math.max(margin, Math.min(viewWidth - margin, cursorX))
    actor.facing = targetX >= actor.x ? 1 : -1
    actor.x += (targetX - actor.x) * Math.min(1, dt * 14)
    actor.y = actor.floorY
    actor.state = 'idle'
    const catchLine = actor.y - actor.petHeight * 0.72
    const halfW = 92 * actor.scale
    for (const item of g.items) {
      item.y += item.vy * dt
      item.rot += dt * 1.6
      if (
        !item.done &&
        item.y >= catchLine &&
        item.y <= catchLine + 80 &&
        Math.abs(item.x - actor.x) < halfW
      ) {
        item.done = true
        g.score += 1
        showBubble(tr('game.catch.caught'), 700)
      }
    }
    g.items = g.items.filter((item) => !item.done && item.y < actor!.y + 14)
    updateHud()
  } else if (activeGame.kind === 'teaser') {
    const g = activeGame
    g.timeLeft -= dt
    if (g.timeLeft <= 0) {
      finishArcadeGame(g)
      return
    }
    g.cooldown = Math.max(0, g.cooldown - dt)
    if (g.toyHidden > 0) {
      g.toyHidden -= dt
      if (g.toyHidden <= 0) {
        g.toyX = cursorX
        g.toyY = cursorY
      }
    } else {
      g.toyX += (cursorX - g.toyX) * Math.min(1, dt * 10)
      g.toyY += (cursorY - g.toyY) * Math.min(1, dt * 10)
    }
    const margin = 50 * actor.scale
    const targetX = Math.max(margin, Math.min(viewWidth - margin, g.toyX))
    if (g.cooldown <= 0 && g.toyHidden <= 0) {
      if (!isOneShotState(actor.state)) {
        actor.state = 'walk'
        actor.stateTime = 0
        actor.targetX = targetX
        actor.facing = targetX >= actor.x ? 1 : -1
        actor.speedOverride = 260
      }
      const headY = actor.y - actor.petHeight * 0.75
      if (
        Math.abs(actor.x - g.toyX) < 64 * actor.scale &&
        Math.abs(headY - g.toyY) < 150 * actor.scale
      ) {
        g.score += 1
        g.cooldown = 1.0
        g.toyHidden = 0.45
        actor.speedOverride = null
        actor.play('jump')
        showBubble(tr('game.teaser.caught'), 800)
      }
    }
    updateHud()
  }
}

function renderRps(): void {
  const g = activeGame
  if (!g || g.kind !== 'rps') return
  rpsTitle.textContent = tr('game.rps.name')
  rpsClose.setAttribute('aria-label', tr('game.exit'))
  rpsScore.textContent = tr('game.rps.score', { you: g.you, pet: g.pet })
  rpsYouLabel.textContent = tr('game.rps.youLabel')
  rpsPetLabel.textContent = tr('game.rps.petLabel')
  rpsYouHand.textContent = g.youHand === '?' ? '?' : RPS_EMOJI[g.youHand as RpsMove]
  rpsPetHand.textContent = g.petHand === '?' ? '?' : RPS_EMOJI[g.petHand as RpsMove]
  rpsRule.textContent = tr('game.rps.rule')
  for (const button of rpsButtons) {
    const move = button.dataset.move as RpsMove
    button.textContent = tr(`game.rps.${move}` as MessageKey)
  }
}

function finishRps(g: Extract<ArcadeState, { kind: 'rps' }>): void {
  g.over = true
  activeGame = null
  gameResultKind = 'rps'
  rpsPanel.classList.add('hidden')
  gameResultTitle.textContent = tr(g.you >= 3 ? 'game.rps.youWon' : 'game.rps.petWon')
  gameResultScore.textContent = tr('game.rps.score', { you: g.you, pet: g.pet })
  gameResultBest.textContent = ''
  gameAgainBtn.textContent = tr('game.again')
  gameQuitBtn.textContent = tr('game.exit')
  gameResultTip.textContent = tr('game.resultTip')
  gameResult.classList.remove('hidden')
  scheduleResultExit()
  hideBubble()
  if (actor) {
    actor.speedOverride = null
    actor.play(g.you >= 3 ? 'sneeze' : 'dance')
  }
}

function playRps(move: RpsMove): void {
  const g = activeGame
  if (!g || g.kind !== 'rps' || g.over || g.locked) return
  g.locked = true
  g.youHand = move
  const petMove = pickOne<RpsMove>(['rock', 'paper', 'scissors'])
  g.petHand = petMove
  let outcome: 'win' | 'lose' | 'draw'
  if (move === petMove) outcome = 'draw'
  else if (
    (move === 'rock' && petMove === 'scissors') ||
    (move === 'paper' && petMove === 'rock') ||
    (move === 'scissors' && petMove === 'paper')
  ) {
    outcome = 'win'
  } else {
    outcome = 'lose'
  }
  if (outcome === 'win') g.you += 1
  else if (outcome === 'lose') g.pet += 1
  const petPickText = tr(`game.rps.${petMove}` as MessageKey)
  const outcomeText = tr(
    outcome === 'win' ? 'game.rps.win' : outcome === 'lose' ? 'game.rps.lose' : 'game.rps.draw'
  )
  rpsResult.textContent = `${outcomeText} ${tr('game.rps.petPick', { pick: petPickText })}`
  renderRps()
  if (g.you >= 3 || g.pet >= 3) {
    window.setTimeout(() => {
      if (activeGame === g) finishRps(g)
    }, 550)
    return
  }
  if (outcome === 'win') actor?.play('spin')
  else if (outcome === 'lose') actor?.play('dance')
  else actor?.play('curious')
  showBubble(
    outcome === 'win'
      ? tr('game.rps.win')
      : outcome === 'lose'
        ? tr('game.rps.lose')
        : tr('game.rps.draw'),
    1400
  )
  window.setTimeout(() => {
    if (activeGame === g) g.locked = false
  }, 650)
}

function drawGame(context: CanvasRenderingContext2D): void {
  if (!activeGame || !actor) return
  if (activeGame.kind === 'catch') {
    for (const item of activeGame.items) {
      context.save()
      context.translate(item.x, item.y)
      context.rotate(item.rot)
      const w = 26
      const h = 34
      context.fillStyle = '#f4f1e8'
      context.strokeStyle = '#050505'
      context.lineWidth = 2.5
      context.lineJoin = 'round'
      context.beginPath()
      context.moveTo(-w / 2, -h / 2)
      context.lineTo(w / 2 - 8, -h / 2)
      context.lineTo(w / 2, -h / 2 + 8)
      context.lineTo(w / 2, h / 2)
      context.lineTo(-w / 2, h / 2)
      context.closePath()
      context.fill()
      context.stroke()
      context.beginPath()
      context.moveTo(w / 2 - 8, -h / 2)
      context.lineTo(w / 2 - 8, -h / 2 + 8)
      context.lineTo(w / 2, -h / 2 + 8)
      context.stroke()
      if (item.kind === 1) {
        context.beginPath()
        context.arc(0, 4, 6, 0, Math.PI * 2)
        context.fillStyle = '#e63946'
        context.fill()
        context.stroke()
      } else if (item.kind === 2) {
        context.beginPath()
        context.moveTo(-6, 0)
        context.lineTo(0, 6)
        context.lineTo(6, 0)
        context.stroke()
      } else {
        context.beginPath()
        context.moveTo(-6, -3)
        context.lineTo(6, -3)
        context.moveTo(-6, 4)
        context.lineTo(4, 4)
        context.stroke()
      }
      context.restore()
    }
  } else if (activeGame.kind === 'teaser') {
    const g = activeGame
    if (g.toyHidden > 0) return
    const now = performance.now()
    const r = 9 + Math.sin(now / 120) * 1.5
    context.save()
    context.lineCap = 'round'
    context.strokeStyle = '#050505'
    context.lineWidth = 3
    context.beginPath()
    context.moveTo(g.toyX, g.toyY)
    context.quadraticCurveTo(g.toyX + 22, g.toyY - 26, g.toyX + 30, g.toyY - 46)
    context.stroke()
    context.beginPath()
    context.ellipse(g.toyX + 34, g.toyY - 54, 10, 17, -0.5, 0, Math.PI * 2)
    context.fillStyle = '#e63946'
    context.fill()
    context.stroke()
    context.beginPath()
    context.arc(g.toyX, g.toyY, r, 0, Math.PI * 2)
    context.fillStyle = '#e63946'
    context.fill()
    context.stroke()
    context.beginPath()
    context.arc(g.toyX - 3, g.toyY - 3, 2.5, 0, Math.PI * 2)
    context.fillStyle = '#ffffff'
    context.fill()
    context.restore()
  }
}

/* ---------- 输入 ---------- */

let pendingDrag: { pointerId: number; startX: number; startY: number } | null = null
let lastDragLine = 0

window.addEventListener('resize', resize)
resize()

window.addEventListener('pointermove', (event) => {
  cursorX = event.clientX
  cursorY = event.clientY
  if (inGame || steal) return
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
        showBubble(tr(pickOne(DRAG_LINE_KEYS)), 2200)
      }
      actor.dragTo(event.clientX, event.clientY)
    }
    return
  }
  setInteractive(isOverPet(event.clientX, event.clientY))
})

window.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !actor) return
  if (inGame) {
    const target = event.target as HTMLElement | null
    if (!gameResult.classList.contains('hidden')) {
      if (!target?.closest('#game-result')) exitGame()
    } else if (activeGame?.kind === 'rps') {
      if (!target?.closest('#rps-panel')) exitGame()
    }
    return
  }
  if (steal) {
    stopCursorSteal(true)
    return
  }
  if (!isOverPet(event.clientX, event.clientY)) return
  pendingDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY }
  setInteractive(true)
  event.preventDefault()
})

function handlePetClick(): void {
  if (!actor || inGame || steal) return
  actor.play(pickOne(['wave', 'jump', 'curious', 'spin']))
  showBubble(tr(pickOne(CLICK_LINE_KEYS)), 2600)
}

function finishPointer(event: PointerEvent): void {
  if (inGame || steal) return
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
  if (inGame || steal) return
  if (isOverPet(event.clientX, event.clientY)) window.petApi.openStudio()
})

window.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  if (inGame || steal) return
  if (isOverPet(event.clientX, event.clientY)) window.petApi.showPetMenu()
})

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  if (inGame) exitGame()
  else if (steal) stopCursorSteal(true)
})

gameExitBtn.addEventListener('click', () => exitGame())
gameQuitBtn.addEventListener('click', () => exitGame())
rpsClose.addEventListener('click', () => exitGame())
gameAgainBtn.addEventListener('click', () => {
  startGame(gameResultKind ?? 'catch')
})
for (const button of rpsButtons) {
  button.addEventListener('click', () => playRps(button.dataset.move as RpsMove))
}

window.addEventListener('dragover', (event) => {
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  if (!inGame) dropHint.classList.remove('hidden')
})

window.addEventListener('dragleave', () => {
  dropHint.classList.add('hidden')
})

window.addEventListener('drop', async (event) => {
  event.preventDefault()
  dropHint.classList.add('hidden')
  if (inGame) return
  const file = event.dataTransfer?.files?.[0]
  if (!file || !actor) return
  const filePath = window.petApi.getPathForFile(file)
  if (!filePath) {
    showBubble(tr('pet.dropNoPath'))
    return
  }
  const result = await window.petApi.importDroppedFile(filePath)
  if (result.ok) {
    showBubble(
      tr('pet.fed', { name: result.fileName ?? (lang === 'en' ? 'file' : '文件') })
    )
    actor.play('dance')
  } else {
    showBubble(
      tr('pet.biteFail', { error: result.error ?? tr('pet.unknownReason') })
    )
    actor.play('sneeze')
  }
})

window.petApi.onPetUpdated((pack) => {
  if (pack) void loadPack(pack)
  else void loadPack(createDefaultPack())
})

window.petApi.onPetCommand((command) => {
  if (command.type === 'settings') {
    const prev = petSettings
    petSettings = { ...command.settings }
    if (prev.language !== petSettings.language) applyLanguage(petSettings.language)
    actor?.applySettings(petSettings)
    if (prev.autoWander !== petSettings.autoWander) {
      showBubble(petSettings.autoWander ? tr('pet.wanderOn') : tr('pet.wanderOff'))
    } else if (prev.energy !== petSettings.energy) {
      showBubble(tr(`pet.energy.${petSettings.energy}` as MessageKey))
    }
    return
  }
  if (command.type === 'game') {
    startGame(command.game)
    return
  }
  if (command.type === 'steal-cursor') {
    if (inGame) exitGame()
    startCursorSteal()
    return
  }
  if (command.type === 'stop-game') {
    exitGame()
    return
  }
  if (!actor) return
  if (command.type === 'reset') {
    if (inGame) exitGame()
    if (steal) stopCursorSteal(false)
    actor.reset()
    showBubble(tr('pet.home'))
  } else if (command.type === 'toggle-wander') {
    const next = { ...petSettings, autoWander: !petSettings.autoWander }
    petSettings = next
    actor.applySettings(next)
    showBubble(next.autoWander ? tr('pet.wanderOn') : tr('pet.wanderOff'))
    void window.petApi.updatePetSettings({ autoWander: next.autoWander })
  } else if (command.type === 'react') {
    if (!inGame) actor.play('react')
  } else if (command.type === 'play') {
    if (!inGame) actor.play(command.animation)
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
  applyLanguage(petSettings.language)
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
    if (steal) updateSteal(dt)
    if (actor.pendingMischief && !steal && !inGame && !dragging) {
      actor.pendingMischief = false
      startCursorSteal()
    }
    if (activeGame) updateGame(dt)
    actor.update(dt)
    actor.draw(ctx!)
    if (steal && steal.phase === 'carry') drawStolenCursor(ctx!)
    if (activeGame) drawGame(ctx!)
    positionBubble()
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)


