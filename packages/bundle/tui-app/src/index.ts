/**
 * @deepseek-ai/dsh-tui — interactive terminal application. It creates or
 * resumes one Agent through the core registry, renders its Session events and
 * live stream with Ink, answers approval requests from the keyboard, and
 * exits through the launcher's `appExit`. It opens no port and mounts no Host.
 *
 * @module @deepseek-ai/dsh-tui
 */

import { randomUUID } from 'node:crypto'
import { createElement } from 'react'
import { render } from 'ink'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent, AgentOptions } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import { installModelSelection } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-fs'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { APPROVAL_POLICIES, setApprovalPolicy, type ApprovalPolicy } from '@deepseek-ai/dsh-user-approval'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-cmdline'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from './startup.ts'
import { Controller } from './controller.ts'
import { runSlash, type CommandHost } from './commands.ts'
import { App } from './ui.ts'

/** Stable Cordis plugin name. */
export const name = 'tui-runner'

/** Core services required before the interface can open. */
export const inject = ['agentDefaultModel', 'agents', 'sessions']

/** Plugin config: launch options resolved from this app's injected provider service. */
export interface Config {
  /** First prompt to submit once the interface is open. */
  prompt?: string
  /** Session id to resume, or `true` for the newest Session of this directory. */
  resume?: string | true
  /** Permission preset applied before the first prompt. */
  permissionMode?: string
  /** Approval behavior applied after preset selection. */
  approvalPolicy?: ApprovalPolicy
}

export const Config: z<Config> = z.object({
  prompt: z.string(),
  resume: z.union([z.string(), z.const(true)]),
  permissionMode: z.string(),
  approvalPolicy: z.union([...APPROVAL_POLICIES]),
})

/**
 * Resolve the Session id `--resume` names. A bare flag selects the newest
 * non-subagent Session recorded in this directory.
 * @param ctx - plugin context carrying the Session query service.
 * @param resume - exact id or `true`.
 * @param cwd - working directory Sessions must have been recorded in.
 * @returns the Session id to resume.
 */
async function resolveResume(ctx: Context, resume: string | true, cwd: string): Promise<SessionId> {
  if (resume !== true) return brandString<SessionId>(resume)
  const query = ctx.get('sessionQuery')
  if (query === undefined) throw new Error('--resume without an id requires the sessionQuery service')
  const match = (await query.listSessions()).find(record =>
    record.header.cwd === cwd && record.header.origin !== 'subagent' && !record.live)
  if (match === undefined) throw new Error(`no previous Session was recorded in ${cwd}`)
  return match.header.id
}

/**
 * Run the interface until the user leaves.
 * @param ctx - plugin context.
 * @param config - launch options.
 * @param exit - launcher exit request.
 */
async function run(ctx: Context, config: Config, exit: (code: number) => void): Promise<void> {
  await ctx.get('loader')?.await()
  const agents = ctx.get('agents')
  const defaultModel = ctx.get('agentDefaultModel')
  if (agents === undefined || defaultModel === undefined) return
  if (!process.stdin.isTTY) throw new Error('dsh --profile tui needs an interactive terminal; use --profile headless for scripts')

  const permissions = ctx.get('permissionPresets')
  const approval = ctx.get('approval')
  if (config.permissionMode !== undefined) {
    if (permissions === undefined) throw new Error('--permission-mode requires the permissionPresets service')
    permissions.resolve(config.permissionMode)
  }
  if (config.approvalPolicy !== undefined && approval === undefined) {
    throw new Error('--approval-policy requires the approval service')
  }

  const selection = defaultModel.currentSelection()
  const agentOptions: AgentOptions = { ...selection }
  const setup = (agentCtx: Context, agent: Agent): void => {
    if (config.resume !== undefined) agent.model.select({ ...selection })
    installModelSelection(agentCtx)
  }
  const fs = ctx.get('fs')
  const cwd = fs === undefined ? process.cwd() : fs.processPath(await fs.resolve('.'))
  const agent = config.resume === undefined
    ? (await agents.create({ sessionId: brandString<SessionId>(`session-${randomUUID()}`), meta: { cwd }, agentOptions, setup })).agent
    : (await agents.resume({ resumeSessionId: await resolveResume(ctx, config.resume, cwd), agentOptions, setup })).agent
  await agent.whenIdle()
  if (config.permissionMode !== undefined && permissions !== undefined) permissions.set(agent.session, config.permissionMode)
  if (config.approvalPolicy !== undefined) setApprovalPolicy(agent.session, config.approvalPolicy)

  const controller = new Controller()
  controller.replay(agent)
  const stops = [
    ctx.on('session/event', (session, event) => { if (session === agent.session) controller.applyEvent(event) }),
    ctx.on('agent/assistant-stream', ({ agent: subject, frame }) => { if (subject === agent) controller.applyFrame(frame) }),
    // One terminal answerer for this Agent: the keyboard decides.
    ctx.on('approval/request', (request, next) => {
      if (request.agent !== agent) return next()
      return new Promise(resolve => {
        const settle = (outcome: 'allowed-once' | 'rejected' | 'cancelled'): void => {
          request.signal?.removeEventListener('abort', onAbort)
          controller.setApproval(undefined)
          resolve(outcome)
        }
        const onAbort = (): void => { settle('cancelled') }
        request.signal?.addEventListener('abort', onAbort, { once: true })
        controller.setApproval({
          toolName: request.toolName,
          reason: request.reason,
          answer: allowed => { settle(allowed ? 'allowed-once' : 'rejected') },
        })
      })
    }),
  ]

  let quit: () => void = () => undefined
  const host: CommandHost = {
    notice: (text, level) => { controller.notice(text, level) },
    clear: () => { controller.clear() },
    interrupt: () => { agent.cancel({ kind: 'user' }) },
    exit: () => { quit() },
    sessionId: () => agent.session.id,
    setPermissionMode: (mode) => {
      if (permissions === undefined) throw new Error('permission presets are not composed in this profile')
      permissions.set(agent.session, mode)
      controller.notice(`permission preset: ${mode}`)
    },
    setApprovalPolicy: (policy) => {
      if (!APPROVAL_POLICIES.includes(policy as ApprovalPolicy)) throw new Error('approvals must be "ask" or "never"')
      setApprovalPolicy(agent.session, policy as ApprovalPolicy)
      controller.notice(`approval policy: ${policy}`)
    },
    permissionModes: () => permissions?.names ?? [],
  }
  const submit = (text: string): void => {
    if (text.startsWith('/')) { runSlash(host, text); return }
    agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
  }

  const selected = agent.model.current() ?? selection
  const app = render(createElement(App, {
    controller, onSubmit: submit, onInterrupt: host.interrupt, model: selected.model, cwd,
  }), { exitOnCtrlC: false })
  quit = () => { app.unmount() }
  if (config.prompt !== undefined) submit(config.prompt)

  try {
    await app.waitUntilExit()
  } finally {
    for (const stop of stops) stop()
    agent.cancel({ kind: 'user' })
    await agent.whenIdle()
    await ctx.get('sessions')?.flush(agent.session)
    process.stdout.write(`\nResume with: dsh --profile tui --resume ${agent.session.id}\n`)
    exit(0)
  }
}

/**
 * Mount the terminal application.
 * @param ctx - plugin context carrying core services and the launcher-provided exit request.
 * @param config - validated launch options.
 */
export function apply(ctx: Context, config: Config): void {
  const exit = ctx.get('appExit')
  if (exit === undefined) throw new Error('tui-runner: the launcher must provide ctx.appExit before the tree mounts')
  void run(ctx, config, exit).catch((error: unknown) => {
    process.stderr.write(`dsh: ${error instanceof Error ? error.message : String(error)}\n`)
    exit(1)
  })
}
