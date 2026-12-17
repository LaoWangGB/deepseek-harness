/** Plain-text panel renderings. */

import { describe, expect, it } from 'vitest'
import { formatChangeList, formatDiff } from '../src/panels.ts'

describe('formatChangeList', () => {
  it('numbers files and reports binary, oversized, and omitted files', () => {
    const lines = formatChangeList({
      turn: 2, cwd: '/w', total: 4, added: 3, deleted: 1,
      files: [
        { path: 'a.ts', display: 'a.ts', added: 3, deleted: 1 },
        { path: 'b.bin', display: 'b.bin', added: 0, deleted: 0, binary: true },
        { path: 'c.txt', display: 'c.txt', added: 0, deleted: 0, oversized: true },
      ],
    })
    expect(lines[0]).toBe('Turn 2: 4 file(s) changed, +3 -1. Use /diff <n> for one file.')
    expect(lines[1]).toContain('  1  +3 -1')
    expect(lines[2]).toContain('binary')
    expect(lines[3]).toContain('too large')
    expect(lines[4]).toBe('… 1 more file(s) not listed')
  })
})

describe('formatDiff', () => {
  it('prints hunks with headers and marks new files', () => {
    expect(formatDiff({
      kind: 'text', path: 'a', display: 'a.ts', before: false, after: true, coarse: false,
      hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, lines: ['+x'] }],
    })).toEqual(['a.ts (new file)', '@@ -1,0 +1,1 @@', '+x'])
  })

  it('explains binary, oversized, and unchanged files', () => {
    expect(formatDiff({ kind: 'binary', path: 'a', display: 'a' })[0]).toContain('binary')
    expect(formatDiff({ kind: 'oversized', path: 'a', display: 'a' })[0]).toContain('too large')
    expect(formatDiff({ kind: 'text', path: 'a', display: 'a', before: true, after: true, coarse: false, hunks: [] })).toEqual(['a', 'No line changes.'])
  })
})
