import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  boneLabel,
  localizeError,
  localizeNote,
  localizePetName,
  partDisplayName,
  partLabel,
  translate,
  type MessageKey
} from '../src/shared/i18n'
import type { Language } from '../src/shared/types'

describe('i18n', () => {
  it('translates with interpolation in both languages', () => {
    expect(translate('zh', 'studio.partCount', { n: 5 })).toBe('5 块')
    expect(translate('en', 'studio.partCount', { n: 5 })).toBe('5 parts')
    expect(translate('en', 'toast.opacity', { value: 70 })).toBe('Opacity: 70%')
    expect(translate('zh', 'studio.partCount', { n: 5 })).not.toContain('{n}')
  })

  it('keeps unknown placeholders untouched', () => {
    expect(translate('en', 'toast.size', {})).toBe('Size: {name}')
  })

  it('covers every key referenced by the studio markup', () => {
    const html = readFileSync(path.join(__dirname, '../src/renderer/studio.html'), 'utf8')
    const keys = new Set<string>()
    for (const match of html.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)) keys.add(match[1])
    expect(keys.size).toBeGreaterThan(20)
    for (const key of keys) {
      for (const lang of ['zh', 'en'] as Language[]) {
        expect(translate(lang, key as MessageKey), `${lang}:${key}`).not.toBe(key)
      }
    }
  })

  it('localizes pipeline notes, errors, names and part labels', () => {
    expect(localizeNote('嘴巴离家出走了', 'en')).toBe('The mouth ran away from home')
    expect(localizeNote('嘴巴离家出走了', 'zh')).toBe('嘴巴离家出走了')
    expect(localizeNote('未知备注', 'en')).toBe('未知备注')
    expect(localizeError('没有检测到主体，换一张背景简单一点的图试试', 'en')).toContain(
      'No subject detected'
    )
    expect(localizePetName('缝合怪 0 号', 'en')).toBe('Stitchling #0')
    expect(localizePetName('方块人 0 号', 'en')).toBe('Blocky #0')
    expect(localizePetName('阿黄', 'en')).toBe('阿黄')
    expect(partLabel('eyeL', 'zh')).toBe('左眼')
    expect(partLabel('eyeL', 'en')).toBe('Left eye')
    expect(partLabel('unknown', 'en')).toBe('unknown')
    expect(boneLabel('armL', 'zh')).toBe('左臂')
    expect(boneLabel('root', 'en')).toBe('Root')
    expect(boneLabel('custom', 'en')).toBe('custom')
    expect(partDisplayName({ label: 'head' }, 'en')).toBe('Head')
    expect(partDisplayName({ label: 'head', name: ' 大脑袋 ' }, 'en')).toBe('大脑袋')
    expect(partDisplayName({ label: 'head', name: '   ' }, 'zh')).toBe('头')
  })

  it('falls back to the key for missing messages', () => {
    expect(translate('en', 'not.a.key' as MessageKey)).toBe('not.a.key')
  })
})
