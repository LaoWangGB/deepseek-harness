/** Plain-text panel renderings. */

import { describe, expect, it } from 'vitest'
import { formatChangeList, formatDiff, formatOutline, formatStats, formatTeam, formatTrajectory, isStats, outlineTurns } from '../src/panels.ts'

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

describe('stats, outline, trajectory, and team', () => {
  it('formats statistics and rejects non-numeric state', () => {
    const stats = { turns: 2, steps: 3, llmMs: 2500, toolMs: 500, ttftMs: 600, ttftSteps: 2, decodeMs: 1000, decodeTokens: 50 }
    expect(isStats(stats)).toBe(true)
    expect(isStats({ turns: 'x' })).toBe(false)
    expect(isStats(null)).toBe(false)
    expect(formatStats(stats)).toContain('first token    300 ms (mean)')
    expect(formatStats(stats)).toContain('decode speed   50.0 tokens/s')
    expect(formatStats({ ...stats, ttftSteps: 0, decodeMs: 0 }).join('\n')).toContain('n/a')
  })

  it('formats the outline and extracts its entries', () => {
    expect(formatOutline([])).toEqual(['No turns yet.'])
    expect(formatOutline([{ turn: 1, seq: 4, prompt: 'hi', response: 'a\nb' }])).toEqual(['Turn 1  (event 4)', '  > hi', '  < a\n    b'])
    expect(outlineTurns({ turns: [] })).toEqual([])
    expect(outlineTurns({})).toBeUndefined()
  })

  it('lists ledger rows per turn and truncates long ledgers', () => {
    const rows = [{ seq: 1, time: 1000, type: 'turn/start', brief: 'turn 1', turn: 1 }, { seq: 2, time: 3500, type: 'tool/call', brief: 'bash', turn: 1 }, { seq: 3, time: 4000, type: 'turn/start', brief: 'turn 2', turn: 2 }]
    expect(formatTrajectory(rows, 1)[1]).toContain('+   2.50s')
    expect(formatTrajectory(rows, 9)).toEqual(['No events for turn 9.'])
    const many = Array.from({ length: 250 }, (_, i) => ({ seq: i, time: i, type: 'x', brief: '' }))
    expect(formatTrajectory(many)[0]).toContain('50 earlier event(s) omitted')
  })

  it('renders the team board', () => {
    expect(formatTeam(false, [])).toEqual(['Team mode is off.', 'No Team tasks.'])
    expect(formatTeam(true, [{ id: 't1', subject: 'Do', status: 'open', ready: true, blockedBy: ['t0'], ownerName: 'a' }])[1]).toBe('t1  open (ready)  Do  @a  blocked by t0')
  })
})
