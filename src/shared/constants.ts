import type { PetSettings } from './types'

export const DESIGN_HEIGHT = 300
export const DESIGN_WIDTH = 320
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const MAX_MODEL_INPUT_BYTES = 15 * 1024 * 1024

export const DEFAULT_PET_SETTINGS: PetSettings = {
  opacity: 1,
  size: 1,
  autoWander: true,
  allowSleep: true,
  energy: 'normal',
  mischief: true,
  language: 'zh'
}
