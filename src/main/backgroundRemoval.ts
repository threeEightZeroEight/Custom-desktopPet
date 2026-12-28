import * as ort from 'onnxruntime-node'

type SharpFactory = typeof import('sharp').default

let sharpPromise: Promise<SharpFactory> | null = null

/**
 * sharp is loaded on demand: if its native binary cannot be loaded (for
 * example a package built for another CPU architecture) the local matting
 * model is simply unavailable and the renderer falls back to heuristic
 * matting, instead of the whole main process crashing at startup.
 */
async function loadSharp(): Promise<SharpFactory> {
  if (!sharpPromise) {
    sharpPromise = import('sharp')
      .then((mod) => mod.default)
      .catch((error) => {
        sharpPromise = null
        throw error
      })
  }
  return sharpPromise
}

const INPUT_SIZE = 320
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]

const sessions = new Map<string, Promise<ort.InferenceSession>>()

async function getSession(modelPath: string): Promise<ort.InferenceSession> {
  let session = sessions.get(modelPath)
  if (!session) {
    session = ort.InferenceSession.create(modelPath, {
      executionProviders: ['cpu'],
      graphOptimizationLevel: 'all'
    })
    sessions.set(modelPath, session)
  }
  return session
}

/**
 * Local U2Netp matting. Takes an input image buffer and returns a PNG with alpha.
 * Everything stays on this machine; no network access is involved.
 */
export async function removeBackgroundBuffer(input: Buffer, modelPath: string): Promise<Buffer> {
  const [sharp, session] = await Promise.all([loadSharp(), getSession(modelPath)])

  // Auto-orient first so width/height match the pixels we feed to the model.
  const oriented = await sharp(input).rotate().png().toBuffer()
  const meta = await sharp(oriented).metadata()
  const width = meta.width
  const height = meta.height
  if (!width || !height) throw new Error('无法读取图片尺寸')

  const rgb = await sharp(oriented)
    .removeAlpha()
    .resize(INPUT_SIZE, INPUT_SIZE, { fit: 'fill' })
    .raw()
    .toBuffer()

  const plane = INPUT_SIZE * INPUT_SIZE
  const inputData = new Float32Array(plane * 3)
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) {
      inputData[c * plane + i] = (rgb[i * 3 + c] / 255 - MEAN[c]) / STD[c]
    }
  }

  const inputName = session.inputNames[0]
  const outputName = session.outputNames[0]
  const tensor = new ort.Tensor('float32', inputData, [1, 3, INPUT_SIZE, INPUT_SIZE])
  const outputs = await session.run({ [inputName]: tensor })
  const raw = outputs[outputName]?.data as Float32Array | undefined
  if (!raw) throw new Error('模型没有返回蒙版')

  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i]
    if (v < min) min = v
    if (v > max) max = v
  }
  const range = max - min || 1

  const maskRaw = Buffer.alloc(plane)
  for (let i = 0; i < plane; i++) {
    const value = (raw[i] - min) / range
    // Slightly lift the mask so thin limbs and ears survive the resize.
    maskRaw[i] = Math.max(0, Math.min(255, Math.round(Math.pow(value, 0.85) * 255)))
  }

  const mask = await sharp(maskRaw, { raw: { width: INPUT_SIZE, height: INPUT_SIZE, channels: 1 } })
    .resize(width, height, { fit: 'fill' })
    .toColourspace('b-w')
    .raw()
    .toBuffer()

  const { data: rgba } = await sharp(oriented).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4 + 3] = Math.round((rgba[i * 4 + 3] * mask[i]) / 255)
  }

  return sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer()
}
