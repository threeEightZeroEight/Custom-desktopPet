import type { PetSettings } from './types'

export const DESIGN_HEIGHT = 300
export const DESIGN_WIDTH = 320
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const MAX_MODEL_INPUT_BYTES = 15 * 1024 * 1024

export const PART_LABELS: Record<string, string> = {
  head: '头',
  eyeL: '左眼',
  eyeR: '右眼',
  mouth: '嘴',
  torso: '躯干',
  armL: '左臂',
  armR: '右臂',
  legL: '左腿',
  legR: '右腿',
  accessory: '配件'
}

export const DEFAULT_PET_SETTINGS: PetSettings = {
  opacity: 1,
  size: 1,
  autoWander: true,
  allowSleep: true,
  energy: 'normal'
}
