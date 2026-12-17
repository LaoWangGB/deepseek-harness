/** Transcript folding, replay equivalence, and slash command dispatch. */

import { describe, expect, it, vi } from 'vitest'
import { Controller } from '../src/controller.ts'
import { runSlash, type CommandHost } from '../src/commands.ts'
import type { SessionEvent } from '@deepseek-ai/dsh-session'

/** Build a minimal event; the fold reads only `type` and `data`. */
function ev(type: string, data: unknown): SessionEvent {
  return { type, data, seq: 0 } as never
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

  it('keeps the latest todo write and resets it with the Session', () => {
    const c = new Controller()
    c.applyEvent(ev('todo/write', { todos: [{ content: 'a', status: 'pending' }] }))
    c.applyEvent(ev('todo/write', { todos: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress' }] }))
    expect(c.snapshot().todos.map(t => t.status)).toEqual(['completed', 'in_progress'])
    c.reset()
    expect(c.snapshot().todos).toEqual([])
  })

  it('exports the visible transcript as Markdown without notices', () => {
    const c = new Controller()
    c.applyEvent(ev('user/message', { content: text('hi'), source: { kind: 'user' } }))
    c.applyEvent(ev('tool/call', { callId: 'c1', name: 'bash', arguments: '{"command":"ls"}' }))
    c.applyEvent(ev('tool/result', { message: { toolCallId: 'c1', content: text('a.txt') } }))
    c.applyEvent(ev('assistant/message', { message: { content: text('done') } }))
    c.notice('local only')
    const md = c.toMarkdown()
    expect(md).toContain('## User\n\nhi')
    expect(md).toContain('### Tool: bash')
    expect(md).toContain('a.txt')
    expect(md).toContain('## Assistant\n\ndone')
    expect(md).not.toContain('local only')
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

  it('bumps the epoch when the transcript is replaced so the renderer reprints', () => {
    const c = new Controller()
    c.notice('a')
    const before = c.snapshot().epoch
    c.clear()
    c.reset()
    expect(c.snapshot().epoch).toBe(before + 2)
    expect(c.snapshot().entries).toEqual([])
  })

  it('shows and clears the secret prompt', () => {
    const c = new Controller()
    c.setSecret({ title: 'key', onSubmit: () => undefined })
    expect(c.snapshot().secret?.title).toBe('key')
    c.reset()
    c.setSecret(undefined)
    expect(c.snapshot().secret).toBeUndefined()
  })

  it('sets a draft with a fresh nonce each time', () => {
    const c = new Controller()
    c.setDraft('again')
    const first = c.snapshot().draft!.nonce
    c.setDraft('again')
    expect(c.snapshot().draft).toEqual({ text: 'again', nonce: first + 1 })
  })

  it('shows and dismisses a picker', () => {
    const c = new Controller()
    c.setPicker({ title: 't', items: [{ label: 'x', value: 'x' }], onPick: () => undefined })
    expect(c.snapshot().picker?.title).toBe('t')
    c.setPicker(undefined)
    expect(c.snapshot().picker).toBeUndefined()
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

describe('Controller scheduled prompts', () => {
  it('shows scheduled prompts with a marker and still hides other injected context', () => {
    const c = new Controller()
    c.applyEvent(ev('user/message', { content: text('<system-reminder>x</system-reminder>'), source: { kind: 'system-reminder' } }))
    c.applyEvent(ev('user/message', { content: text('check CI'), source: { kind: 'schedule' } }))
    expect(c.snapshot().entries).toHaveLength(1)
    expect(c.snapshot().entries[0]).toMatchObject({ kind: 'user', text: '[scheduled]\ncheck CI' })
  })
})

describe('Controller pending tool calls', () => {
  it('keeps a call outside the transcript until its result arrives', () => {
    const c = new Controller()
    c.applyEvent(ev('tool/call', { callId: 'c1', name: 'bash', arguments: '{}' }))
    expect(c.snapshot().entries).toHaveLength(0)
    expect(c.snapshot().pending).toHaveLength(1)
    c.applyEvent(ev('tool/result', { message: { toolCallId: 'c1', content: text('ok') } }))
    expect(c.snapshot().pending).toHaveLength(0)
    expect(c.snapshot().entries[0]).toMatchObject({ kind: 'tool', result: 'ok' })
  })

  it('closes calls still open at turn end with an error row', () => {
    const c = new Controller()
    c.applyEvent(ev('turn/start', { turn: 1 }))
    c.applyEvent(ev('tool/call', { callId: 'c1', name: 'bash', arguments: '{}' }))
    c.applyEvent(ev('turn/end', { reason: { kind: 'aborted' } }))
    expect(c.snapshot().pending).toHaveLength(0)
    expect(c.snapshot().entries[0]).toMatchObject({ kind: 'tool', result: '(no result)', isError: true })
  })
})

describe('Controller images', () => {
  it('shows image blocks of a user message as a marker line', () => {
    const c = new Controller()
    c.applyEvent(ev('user/message', { content: [{ type: 'image', attachment: { name: 'a.png' } }, ...text('what is this')], source: { kind: 'user' } }))
    expect(c.snapshot().entries[0]).toMatchObject({ kind: 'user', text: '[image: a.png]\nwhat is this' })
  })
})

describe('runSlash', () => {
  function host(): CommandHost & { notices: string[] } {
    const notices: string[] = []
    return {
      notices,
      notice: (t) => { notices.push(t) },
      locale: () => 'en',
      clear: vi.fn(), interrupt: vi.fn(), exit: vi.fn(),
      sessionId: () => 'session-1',
      setPermissionMode: vi.fn(() => { throw new Error('unknown preset "x"') }),
      setApprovalPolicy: vi.fn(),
      permissionModes: () => ['read-only', 'workspace-write'],
      fork: vi.fn(), rewind: vi.fn(), scheduleList: async () => ['t1  active  Daily  next soon'], scheduleAdd: async () => 'Scheduled t1', scheduleChange: async (a, id) => `${a} ${id}`, login: vi.fn(), loginStatus: async () => 'API key set (store)', logout: async () => 'Stored API key removed.', listAgents: async () => ['a  running  s1'], renameSession: vi.fn(), exportTranscript: async () => '/tmp/x.md', selectEffort: vi.fn(), listJobs: () => [], killJob: vi.fn(), remoteCommands: () => [{ name: 'goal', summary: 'set a goal' }], selectModel: vi.fn(), pickSession: vi.fn(), newSession: vi.fn(),
      attachImage: async p => `Staged ${p}`, clearImages: () => 2, stagedImages: () => ['a.png'], listPlugins: () => ['● p'], runShell: async () => 'out', changes: async a => [`diff ${a}`], stats: () => ['turns 1'], outline: () => ['Turn 1'], trajectory: t => [`traj ${t}`], team: async () => ['Team mode is off.'], shell: async () => {}, fetchPage: async u => [`page ${u}`], searchWeb: async q => [`found ${q}`], exportLog: async () => '/tmp/x.jsonl', quote: n => (n === undefined ? ['1  you: hi'] : []), feedback: async l => [`feedback ${l}`], pluginCommand: async a => [`pnpm ${a.join(' ')}`], settings: async l => [`settings ${l}`], mcp: async l => [`mcp ${l}`], listFiles: async p => [`ls ${p}`], openFile: async (p, n) => [`open ${p}:${n}`], statusLines: async () => ['model  m'],
    }
  }

  it('stages, lists, and clears images and lists plugins', async () => {
    const h = host()
    runSlash(h, '/image')
    runSlash(h, '/image clear')
    runSlash(h, '/image shot.png')
    runSlash(h, '/plugins')
    runSlash(h, '/status')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(h.notices).toEqual(['Staged: a.png', 'Dropped 2 staged image(s).', '● p', 'Staged shot.png', 'model  m'])
  })

  it('runs known commands and aliases', () => {
    const h = host()
    runSlash(h, '/session')
    runSlash(h, '/quit')
    expect(h.notices).toEqual(['session-1'])
    expect(h.exit).toHaveBeenCalled()
  })

  it('shows an empty job list and routes /jobs kill and /effort', () => {
    const h = host()
    runSlash(h, '/jobs')
    runSlash(h, '/jobs kill job-1')
    runSlash(h, '/effort high')
    expect(h.notices).toEqual(['No background jobs.'])
    expect(h.killJob).toHaveBeenCalledWith('job-1')
    expect(h.selectEffort).toHaveBeenCalledWith('high')
  })

  it('runs /rename, requires a title, and reports agents and exports', async () => {
    const h = host()
    runSlash(h, '/rename Fix the build')
    runSlash(h, '/rename')
    runSlash(h, '/agents')
    runSlash(h, '/export')
    await new Promise(done => setTimeout(done, 0))
    expect(h.renameSession).toHaveBeenCalledWith('Fix the build')
    expect(h.notices).toEqual(['usage: /rename <title>', 'a  running  s1', 'Saved /tmp/x.md'])
  })

  it('opens the hidden key prompt and reports login status', async () => {
    const h = host()
    runSlash(h, '/login')
    runSlash(h, '/login status')
    runSlash(h, '/logout')
    await new Promise(done => setTimeout(done, 0))
    expect(h.login).toHaveBeenCalledTimes(1)
    expect(h.notices).toEqual(['API key set (store)', 'Stored API key removed.'])
  })

  it('routes /schedule subcommands and rejects an unknown verb', async () => {
    const h = host()
    runSlash(h, '/schedule')
    runSlash(h, '/schedule add in 5m hi')
    runSlash(h, '/schedule pause t1')
    runSlash(h, '/schedule bogus')
    await new Promise(done => setTimeout(done, 0))
    expect(h.notices).toEqual([expect.stringContaining('usage: /schedule'), 't1  active  Daily  next soon', 'Scheduled t1', 'pause t1'])
  })

  it('routes /fork and /rewind to the host', () => {
    const h = host()
    runSlash(h, '/fork')
    runSlash(h, '/rewind')
    expect(h.fork).toHaveBeenCalled()
    expect(h.rewind).toHaveBeenCalled()
  })

  it('lists plugin commands in /help', () => {
    const h = host()
    runSlash(h, '/help')
    expect(h.notices[0]).toContain('/goal  set a goal')
  })

  it('routes /model, /resume and /new to the host', () => {
    const h = host()
    runSlash(h, '/model deepseek-pro')
    runSlash(h, '/resume')
    runSlash(h, '/new')
    expect(h.selectModel).toHaveBeenCalledWith('deepseek-pro')
    expect(h.pickSession).toHaveBeenCalled()
    expect(h.newSession).toHaveBeenCalled()
  })

  it('lists presets without an argument and reports command failures as notices', () => {
    const h = host()
    runSlash(h, '/permissions')
    runSlash(h, '/permissions x')
    expect(runSlash(h, '/nope')).toBe(false)
    expect(h.notices).toEqual(['presets: read-only, workspace-write', 'unknown preset "x"'])
  })
})
