/** Transcript folding, replay equivalence, and slash command dispatch. */

import { describe, expect, it, vi } from 'vitest'
import { Controller } from '../src/controller.ts'
import { runSlash, type CommandHost } from '../src/commands.ts'
import type { SessionEvent } from '@deepseek-ai/dsh-session'

/** Build a minimal event; the fold reads only `type` and `data`. */
function ev(type: string, data: unknown): SessionEvent {
  return { type, data, seq: 0 } as unknown as SessionEvent
}

const text = (value: string): { type: 'text'; text: string }[] => [{ type: 'text', text: value }]

describe('Controller', () => {
  it('folds a turn with reasoning, a tool call, its result, and the answer', () => {
    const c = new Controller()
    c.applyEvent(ev('turn/start', { turn: 1 }))
    c.applyEvent(ev('user/message', { content: text('list files'), source: { kind: 'user' } }))
    c.applyFrame({ type: 'chunk', chunk: { type: 'reasoning-delta', text: 'thinking' } } as never)
    c.applyFrame({ type: 'chunk', chunk: { type: 'text-delta', text: 'par' } } as never)
    expect(c.snapshot().live).toEqual({ text: 'par', reasoning: 'thinking' })
    c.applyEvent(ev('tool/call', { callId: 'c1', name: 'bash', arguments: '{"command":"ls"}' }))
    c.applyEvent(ev('tool/result', { message: { toolCallId: 'c1', content: text('a.txt') } }))
    c.applyEvent(ev('assistant/message', { message: { content: text('done') } }))
    c.applyEvent(ev('turn/end', { reason: { kind: 'completed' } }))
    const { entries, status, live } = c.snapshot()
    expect(entries.map(e => e.kind)).toEqual(['user', 'tool', 'reasoning', 'assistant'])
    expect(entries[1]).toMatchObject({ name: 'bash', result: 'a.txt' })
    expect(status).toBe('idle')
    expect(live).toEqual({ text: '', reasoning: '' })
  })

  it('hides injected user-role context', () => {
    const c = new Controller()
    c.applyEvent(ev('user/message', { content: text('<system-reminder>'), source: { kind: 'system-reminder' } }))
    expect(c.snapshot().entries).toEqual([])
  })

  it('reports an interrupted turn and a failed turn', () => {
    const c = new Controller()
    c.applyEvent(ev('turn/end', { reason: { kind: 'aborted', reason: { kind: 'user' } } }))
    c.applyEvent(ev('turn/end', { reason: { kind: 'error', error: { code: 'E', message: 'boom' } } }))
    expect(c.snapshot().entries.map(e => e.kind === 'notice' && e.text)).toEqual(['Interrupted.', 'E: boom'])
  })

  it('notifies subscribers and stops after disposal', () => {
    const c = new Controller()
    const listener = vi.fn()
    const dispose = c.subscribe(listener)
    c.notice('hi')
    dispose()
    c.notice('ignored by listener')
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('runSlash', () => {
  function host(): CommandHost & { notices: string[] } {
    const notices: string[] = []
    return {
      notices,
      notice: t => { notices.push(t) },
      clear: vi.fn(), interrupt: vi.fn(), exit: vi.fn(),
      sessionId: () => 'session-1',
      setPermissionMode: vi.fn(() => { throw new Error('unknown preset "x"') }),
      setApprovalPolicy: vi.fn(),
      permissionModes: () => ['read-only', 'workspace-write'],
    }
  }

  it('runs known commands and aliases', () => {
    const h = host()
    runSlash(h, '/session')
    runSlash(h, '/quit')
    expect(h.notices).toEqual(['session-1'])
    expect(h.exit).toHaveBeenCalled()
  })

  it('lists presets without an argument and reports command failures as notices', () => {
    const h = host()
    runSlash(h, '/permissions')
    runSlash(h, '/permissions x')
    runSlash(h, '/nope')
    expect(h.notices).toEqual(['presets: read-only, workspace-write', 'unknown preset "x"', 'Unknown command /nope. Type /help.'])
  })
})
