/** Language selection and localized chrome text. */

import { describe, expect, it } from 'vitest'
import { COMMANDS } from '../src/commands.ts'
import { resolveLocale, summaryOf, uiText } from '../src/locale.ts'

describe('resolveLocale', () => {
  it('prefers the flag, then DSH_LANG, LC_ALL, LC_MESSAGES, and LANG', () => {
    expect(resolveLocale('zh', { LANG: 'en_US.UTF-8' })).toBe('zh')
    expect(resolveLocale('en', { LANG: 'zh_CN.UTF-8' })).toBe('en')
    expect(resolveLocale(undefined, { LANG: 'zh_CN.UTF-8' })).toBe('zh')
    expect(resolveLocale(undefined, { DSH_LANG: 'en', LANG: 'zh_CN.UTF-8' })).toBe('en')
    expect(resolveLocale(undefined, { LC_ALL: 'zh_TW', LANG: 'en_US' })).toBe('zh')
    expect(resolveLocale(undefined, {})).toBe('en')
    expect(resolveLocale('fr', { LANG: 'C' })).toBe('en')
  })
})

describe('translations', () => {
  it('translate every built-in command summary', () => {
    for (const command of COMMANDS) expect(summaryOf('zh', command.name, command.summary), command.name).not.toBe(command.summary)
  })

  it('keep English summaries and format dynamic chrome text', () => {
    expect(summaryOf('en', 'help', 'list commands')).toBe('list commands')
    expect(summaryOf('zh', 'unknown', 'fallback')).toBe('fallback')
    expect(uiText('zh').imagesStaged(2)).toBe('已暂存 2 张图片')
    expect(uiText('en').allow('bash')).toBe('Allow bash?')
  })
})
