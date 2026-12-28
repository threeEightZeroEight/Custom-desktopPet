export type PartLabel =
  | 'head'
  | 'eyeL'
  | 'eyeR'
  | 'mouth'
  | 'torso'
  | 'armL'
  | 'armR'
  | 'legL'
  | 'legR'
  | 'accessory'

export interface PetPart {
  id: string
  label: PartLabel
  /** Optional user-given name; falls back to the localized label when empty. */
  name?: string
  /** PNG data URL, cropped to this part's bounding box. */
  dataUrl: string
  /** Display width in rig units (the rig is normalized to about 300 units tall). */
  width: number
  /** Display height in rig units. */
  height: number
}

export interface RigBone {
  id: string
  parent: string | null
  /** Rest position relative to the parent bone, in rig units. */
  x: number
  y: number
  restRotation?: number
}

export interface RigSlot {
  id: string
  bone: string
  partId: string
  /** Position relative to the bone origin, in rig units. */
  x: number
  y: number
  rotation?: number
  scaleX?: number
  scaleY?: number
  flipX?: boolean
  flipY?: boolean
  z: number
}

export interface PetRig {
  version: 1
  width: number
  height: number
  bones: RigBone[]
  slots: RigSlot[]
  fitScore: number
  abstractLevel: number
  /** Joint stretch amount, 0 (rigid cutout) to 100 (rubber sheet). Defaults to 100. */
  stretch?: number
  notes: string[]
}

export interface PetPack {
  id: string
  name: string
  createdAt: string
  sourceImageDataUrl?: string
  /** Downscaled cutout (transparent background) used for manual slicing. */
  mattedImageDataUrl?: string
  parts: PetPart[]
  rig: PetRig
}

export interface PetSummary {
  id: string
  name: string
  createdAt: string
  fitScore: number
  abstractLevel: number
  partCount: number
}

export interface ImportFileResult {
  ok: boolean
  inboxPath?: string
  fileName?: string
  size?: number
  error?: string
}

export interface UndoResult {
  ok: boolean
  restored?: string
  error?: string
}

export interface SavePetResult {
  ok: boolean
  id?: string
  error?: string
}

export interface Capabilities {
  backgroundRemoval: 'onnx' | 'heuristic'
  version: string
}

export interface RemoveBackgroundResult {
  ok: boolean
  dataUrl?: string
  engine?: 'onnx' | 'heuristic'
  error?: string
}

export type PetAnimation =
  | 'wave'
  | 'dance'
  | 'jump'
  | 'spin'
  | 'stretch'
  | 'curious'
  | 'sneeze'

export type PetEnergy = 'calm' | 'normal' | 'playful'

export type Language = 'zh' | 'en'

export type PetGame = 'catch' | 'rps' | 'teaser'

export interface PetSettings {
  /** Window opacity, clamped to 0.25 - 1. */
  opacity: number
  /** Size multiplier applied on top of the screen-based default scale, clamped to 0.5 - 1.6. */
  size: number
  autoWander: boolean
  allowSleep: boolean
  energy: PetEnergy
  /** Let the pet occasionally borrow the cursor for a few seconds. */
  mischief: boolean
  language: Language
}

export type PetCommand =
  | { type: 'reset' }
  | { type: 'toggle-wander' }
  | { type: 'react' }
  | { type: 'play'; animation: PetAnimation }
  | { type: 'steal-cursor' }
  | { type: 'game'; game: PetGame }
  | { type: 'stop-game' }
  | { type: 'settings'; settings: PetSettings }
  | { type: 'toast'; text: string }

export interface PetApi {
  getWorkArea(): Promise<{ x: number; y: number; width: number; height: number }>
  setInteractive(interactive: boolean): void
  getActivePet(): Promise<PetPack | null>
  listPets(): Promise<PetSummary[]>
  savePet(pack: PetPack): Promise<SavePetResult>
  activatePet(id: string): Promise<{ ok: boolean; error?: string }>
  deletePet(id: string): Promise<{ ok: boolean; error?: string }>
  openStudio(): void
  quit(): void
  showPetMenu(): void
  getPetSettings(): Promise<PetSettings>
  updatePetSettings(patch: Partial<PetSettings>): Promise<PetSettings>
  getPathForFile(file: File): string
  importDroppedFile(filePath: string): Promise<ImportFileResult>
  undoLastImport(): Promise<UndoResult>
  openPath(target: string): Promise<{ ok: boolean; error?: string }>
  showInFolder(target: string): Promise<{ ok: boolean; error?: string }>
  removeBackground(dataUrl: string): Promise<RemoveBackgroundResult>
  getCapabilities(): Promise<Capabilities>
  onPetUpdated(callback: (pack: PetPack | null) => void): () => void
  onPetCommand(callback: (command: PetCommand) => void): () => void
  onSettingsChanged(callback: (settings: PetSettings) => void): () => void
  onOpenTutorial(callback: () => void): () => void
  onPetsChanged(callback: () => void): () => void
}

declare global {
  interface Window {
    petApi: PetApi
  }
}
