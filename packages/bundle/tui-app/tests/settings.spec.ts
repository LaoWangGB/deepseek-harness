/** `/settings` and `/mcp` command logic over fake service ports. */

import { describe, expect, it, vi } from 'vitest'
import { formatMcp, mcpEntry, parseValue, runMcp, runSettings, type SettingsEntry, type SettingsPort } from '../src/settings.ts'

function port(entries: SettingsEntry[]): SettingsPort & { mutate: ReturnType<typeof vi.fn> } {
  return { describe: () => entries, mutate: vi.fn(async () => {}) }
}

const llm: SettingsEntry = { ns: 'llm', revision: 3, value: { model: 'a', nested: { x: 1 } }, secrets: [{ path: ['apiKey'], set: true }] }

describe('parseValue', () => {
  it('parses JSON and falls back to the raw string', () => {
    expect(parseValue('12')).toBe(12)
    expect(parseValue('true')).toBe(true)
    expect(parseValue('["a"]')).toEqual(['a'])
    expect(parseValue('deepseek-v4')).toBe('deepseek-v4')
  })
})

describe('runSettings', () => {
  it('lists entries and shows one value', async () => {
    const p = port([llm, { ns: 'agent', revision: 0, value: {} }])
    expect((await runSettings(p, ''))[1]).toBe('agent')
    expect((await runSettings(p, 'llm')).join('\n')).toContain('"model": "a"')
    await expect(runSettings(p, 'nope')).rejects.toThrow('No configurable entry "nope"')
  })

  it('sets and unsets a path with the read revision', async () => {
    const p = port([llm])
    await runSettings(p, 'set llm nested.x 5')
    expect(p.mutate).toHaveBeenCalledWith('llm', [{ op: 'set', path: ['nested', 'x'], value: 5 }], 3)
    await runSettings(p, 'unset llm model')
    expect(p.mutate).toHaveBeenLastCalledWith('llm', [{ op: 'unset', path: ['model'] }], 3)
  })

  it('refuses secrets and incomplete lines', async () => {
    const p = port([llm])
    await expect(runSettings(p, 'set llm apiKey sk-1')).rejects.toThrow('is a secret')
    await expect(runSettings(p, 'set llm model')).rejects.toThrow('usage')
    expect(p.mutate).not.toHaveBeenCalled()
  })
})

describe('MCP', () => {
  const manager = { list: () => [{ name: 'fs', configured: true, status: { state: 'ready' } }], restart: vi.fn(async () => {}), signOut: vi.fn(async () => {}), startAuthorization: vi.fn(async () => {}) }

  it('lists, restarts, and signs out servers', async () => {
    expect(formatMcp([])[0]).toContain('No MCP servers')
    expect((await runMcp(manager, undefined, ''))[0]).toContain('fs')
    expect(await runMcp(manager, undefined, 'restart fs')).toEqual(['Restarted fs.'])
    expect(manager.restart).toHaveBeenCalledWith('fs')
    expect(await runMcp(manager, undefined, 'signout fs')).toEqual(['Signed out of fs.'])
  })

  it('starts an OAuth sign-in and reports the page to open', async () => {
    const auth = { phase: 'waiting-browser', authorizationUrl: 'https://auth.test/x' }
    const oauth = { ...manager, list: () => [{ name: 'gh', configured: true, status: { state: 'needs-auth' }, authorization: auth }] }
    expect(await runMcp(oauth, undefined, 'auth gh')).toEqual([
      'Open this page in a browser to sign in to gh:', 'https://auth.test/x', 'Run /mcp to see when it finishes.'])
    expect(oauth.startAuthorization).toHaveBeenCalledWith('gh')
    expect(formatMcp(oauth.list()).join('\n')).toContain('open in a browser: https://auth.test/x')
    const failed = { ...manager, list: () => [{ name: 'gh', configured: true, status: { state: 'failed' }, authorization: { phase: 'failed', lastError: 'denied' } }] }
    expect(await runMcp(failed, undefined, 'auth gh')).toEqual(['Sign-in to gh: failed (denied)'])
  })

  it('builds stdio and URL entries and writes them through Settings', async () => {
    expect(mcpEntry(['npx', '-y', 'srv'])).toEqual({ transport: 'stdio', command: 'npx', args: ['-y', 'srv'] })
    expect(mcpEntry(['https://x.test/mcp'])).toEqual({ transport: 'streamable-http', url: 'https://x.test/mcp' })
    expect(() => mcpEntry([])).toThrow('usage')
    const p = port([{ ns: 'mcp-manager', revision: 7, value: {} }])
    await runMcp(manager, p, 'add fs npx -y srv')
    expect(p.mutate).toHaveBeenCalledWith('mcp-manager', [{ op: 'set', path: ['servers', 'fs'], value: { transport: 'stdio', command: 'npx', args: ['-y', 'srv'] } }], 7)
    await runMcp(manager, p, 'rm fs')
    expect(p.mutate).toHaveBeenLastCalledWith('mcp-manager', [{ op: 'unset', path: ['servers', 'fs'] }], 7)
    await expect(runMcp(manager, undefined, 'add x y')).rejects.toThrow('settings are not composed')
    await expect(runMcp(manager, p, 'bogus x')).rejects.toThrow('usage')
  })
})
