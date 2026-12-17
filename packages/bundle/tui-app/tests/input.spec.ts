/** Prompt editing, completion detection, and history browsing. */

import { describe, expect, it } from 'vitest'
import { accept, applyKey, completionAt, EMPTY, History, insert, moveLine, type EditKey } from '../src/input.ts'

const NONE: EditKey = { ctrl: false, meta: false, shift: false, backspace: false, delete: false, leftArrow: false, rightArrow: false, return: false }
const key = (patch: Partial<EditKey>): EditKey => ({ ...NONE, ...patch })

describe('input buffer', () => {
  it('inserts at the cursor and edits around it', () => {
    let b = insert(EMPTY, 'helo')
    b = insert({ ...b, cursor: 3 }, 'l')
    expect(b).toEqual({ text: 'hello', cursor: 4 })
    expect(applyKey(b, '', key({ backspace: true }))).toEqual({ text: 'helo', cursor: 3 })
    expect(applyKey(b, '', key({ delete: true }))).toEqual({ text: 'hell', cursor: 4 })
  })

  it('supports line and word kills and line start/end', () => {
    const b = { text: 'one two\nthree', cursor: 7 }
    expect(applyKey(b, 'w', key({ ctrl: true }))).toEqual({ text: 'one \nthree', cursor: 4 })
    expect(applyKey({ ...b, cursor: 3 }, 'k', key({ ctrl: true }))).toEqual({ text: 'one\nthree', cursor: 3 })
    expect(applyKey({ text: 'ab\ncd', cursor: 4 }, 'a', key({ ctrl: true }))?.cursor).toBe(3)
    expect(applyKey({ text: 'ab\ncd', cursor: 0 }, 'e', key({ ctrl: true }))?.cursor).toBe(2)
  })

  it('makes newlines with Shift+Enter or a trailing backslash, and leaves plain Enter to the caller', () => {
    expect(applyKey({ text: 'a', cursor: 1 }, '', key({ return: true, shift: true }))).toEqual({ text: 'a\n', cursor: 2 })
    expect(applyKey({ text: 'a\\', cursor: 2 }, '', key({ return: true }))).toEqual({ text: 'a\n', cursor: 2 })
    expect(applyKey({ text: 'a', cursor: 1 }, '', key({ return: true }))).toBeUndefined()
  })

  it('normalises pasted carriage returns', () => {
    expect(insert(EMPTY, 'a\r\nb\rc').text).toBe('a\nb\nc')
  })

  it('moves between lines keeping the column', () => {
    const b = { text: 'abcd\nef\nghij', cursor: 3 }
    expect(moveLine(b, 1)?.cursor).toBe(7)
    expect(moveLine({ ...b, cursor: 7 }, -1)?.cursor).toBe(2)
    expect(moveLine({ ...b, cursor: 3 }, -1)).toBeUndefined()
  })
})

describe('completion', () => {
  it('detects slash and @file tokens but not an @ inside a word', () => {
    expect(completionAt({ text: '/mo', cursor: 3 })).toMatchObject({ kind: 'slash', query: 'mo' })
    expect(completionAt({ text: '/model x', cursor: 8 })).toBeUndefined()
    expect(completionAt({ text: 'see @src/in', cursor: 11 })).toMatchObject({ kind: 'file', query: 'src/in', start: 4 })
    expect(completionAt({ text: 'see @"my dir/f', cursor: 14 })).toMatchObject({ kind: 'file', quoted: true, query: 'my dir/f' })
    expect(completionAt({ text: 'me@example.com', cursor: 14 })).toBeUndefined()
  })

  it('replaces the token and adds a space only for finished tokens', () => {
    const b = { text: 'see @sr tail', cursor: 7 }
    const c = completionAt(b)!
    expect(accept(b, c, '@src/', false)).toEqual({ text: 'see @src/ tail', cursor: 9 })
    expect(accept(b, c, '@a.ts', true)).toEqual({ text: 'see @a.ts tail', cursor: 10 })
  })
})

describe('History', () => {
  it('browses older and newer entries and restores the draft', () => {
    const h = new History()
    h.push('first'); h.push('second'); h.push('second')
    expect(h.older('draft')).toBe('second')
    expect(h.older('')).toBe('first')
    expect(h.older('')).toBeUndefined()
    expect(h.newer()).toBe('second')
    expect(h.newer()).toBe('draft')
    expect(h.newer()).toBeUndefined()
  })
})
