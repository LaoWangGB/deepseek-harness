/**
 * @deepseek-ai/dsh-tui — interactive terminal application. It creates or
 * resumes one Agent through the core registry, renders its Session events and
 * live stream with Ink, answers approval requests from the keyboard, and
 * exits through the launcher's `appExit`. It opens no port and mounts no Host.
 *
 * @module @deepseek-ai/dsh-tui
 */

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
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
import { extractTextContent } from '@deepseek-ai/dsh-llm/message'
import { APPROVAL_POLICIES, setApprovalPolicy, type ApprovalPolicy } from '@deepseek-ai/dsh-user-approval'
import { SessionLogOffset, type SessionEvent, type SessionId, type SessionSeq } from '@deepseek-ai/dsh-session'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { JobId } from '@deepseek-ai/dsh-jobs'
import type {} from '@deepseek-ai/dsh-jobs'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-cmdline'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-commands'
import { ScheduleId } from '@deepseek-ai/dsh-schedule'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-subagent'
import type {} from '@deepseek-ai/dsh-session-title'
import type { ImageAttachmentRef, ImageMediaType } from '@deepseek-ai/dsh-attachment/types'
import type { AskUserQuestionAnswerItem } from '@deepseek-ai/dsh-user-questions'
import { formatFileMention } from '@deepseek-ai/dsh-file-reference'
import type {} from './startup.ts'
import { Controller } from './controller.ts'
import { COMMANDS, runSlash, type CommandHost } from './commands.ts'
import { App, type Suggestion } from './ui.ts'
import type {} from '@deepseek-ai/dsh-workspace-changes'
import type {} from '@deepseek-ai/dsh-agent-team'
import type {} from '@deepseek-ai/dsh-session-stats'
import type {} from '@deepseek-ai/dsh-session-turn-outline'
import type {} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/dsh-mcp-manager'
import { runPluginCommand as runPackageCommand } from '@deepseek-ai/dsh-plugin-manager/operations'
import type {} from '@deepseek-ai/dsh-app-boot'
import type {} from '@deepseek-ai/dsh-message-feedback'
import type { MessageFeedbackVersion } from '@deepseek-ai/dsh-message-feedback/types'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import { runFeedback } from './feedback.ts'
import { LOCALES, resolveLocale, summaryOf, type Locale } from './locale.ts'
import type {} from '@deepseek-ai/dsh-web'
import { formatPage, formatSearch } from './web.ts'
import { runMcp, runSettings } from './settings.ts'
import { listDirectory, previewFile } from './files.ts'
import { formatDeliverables, formatSkills, refLabel, type DeliveryRow } from './context.ts'
import { formatSessionReferenceMention } from '@deepseek-ai/dsh-session-reference/grammar'
import type {} from '@deepseek-ai/dsh-session-reference'
import type {} from '@deepseek-ai/dsh-skill'
import type {} from '@deepseek-ai/dsh-tool-present/types'
import { formatChangeList, formatDiff, formatOutline, isStats, outlineTurns, formatStats, formatTeam, formatTrajectory, type TrajectoryEvent } from './panels.ts'
import { parseScheduleAdd, titleOf } from './schedule-args.ts'
import { afterLatestTurn, beforeTurn, rewindPoints } from './fork.ts'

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
  /** Interface language; absent follows `DSH_LANG` and the locale variables. */
  locale?: Locale
}

export const Config: z<Config> = z.object({
  prompt: z.string(),
  resume: z.union([z.string(), z.const(true)]),
  permissionMode: z.string(),
  approvalPolicy: z.union([...APPROVAL_POLICIES]),
  locale: z.union([...LOCALES]),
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
 * Build one answer item for a question reply.
 * @param id - question id.
 * @param reply - the user's choice, or undefined when skipped.
 * @returns the answer recorded for the model.
 */
function answerItem(id: string, reply: { selected: string[]; custom?: string } | undefined): AskUserQuestionAnswerItem {
  if (reply === undefined) return { id, selected: [], custom: 'The user skipped this question.' }
  return { id, selected: reply.selected, ...reply.custom === undefined ? {} : { custom: reply.custom } }
}

/** Credential reference the DeepSeek provider reads its API key from. */
const API_KEY_REF = 'DEEPSEEK_API_KEY'

/** Short label for the Session picker. */
function when(createdAt: number): string {
  return new Date(createdAt).toLocaleString()
}

/**
 * Reduce Session events to ledger rows with a one-line description and the turn each belongs to.
 * @param events - the Session log in order.
 * @returns ledger rows for {@link formatTrajectory}.
 */
function trajectoryRows(events: readonly SessionEvent[]): TrajectoryEvent[] {
  let turn: number | undefined
  return events.map((event) => {
    let brief = ''
    switch (event.type) {
      case 'turn/start': turn = event.data.turn; brief = `turn ${event.data.turn}`; break
      case 'turn/end': brief = event.data.reason.kind; break
      case 'step/start':
      case 'step/end': brief = `step ${event.data.step}`; break
      case 'user/message': brief = clip(extractTextContent(event.data.content)); break
      case 'assistant/message': brief = clip(extractTextContent(event.data.message.content)); break
      case 'tool/call': brief = event.data.name; break
      case 'tool/result': brief = clip(extractTextContent(event.data.message.content)); break
      default: break
    }
    return { seq: event.seq, time: event.time, type: event.type, brief, ...turn === undefined ? {} : { turn } }
  })
}

function clip(text: string): string {
  const line = (text.split('\n')[0] ?? '').trim()
  return line.length <= 80 ? line : `${line.slice(0, 79)}…`
}

/** Longest shell output kept for display, in characters. */
const SHELL_OUTPUT_LIMIT = 20_000
/** Time a `!` command may run before it is killed, in milliseconds. */
const SHELL_TIMEOUT_MS = 60_000

/**
 * Run a user-typed shell command with the user's own authority, outside the model and the product sandbox.
 * @param command - shell command line.
 * @param cwd - working directory.
 * @returns combined stdout and stderr, clipped, followed by a nonzero exit code when there is one.
 */
function runShellCommand(command: string, cwd: string): Promise<string> {
  return new Promise((resolveOutput, reject) => {
    const child = spawn(command, { cwd, shell: true, timeout: SHELL_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    const collect = (chunk: Buffer): void => { if (output.length < SHELL_OUTPUT_LIMIT) output += chunk.toString('utf8') }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', reject)
    child.on('close', (code, signal) => {
      const clipped = output.length >= SHELL_OUTPUT_LIMIT ? `${output.slice(0, SHELL_OUTPUT_LIMIT)}\n… output clipped` : output
      let tail = ''
      if (signal !== null) tail = `\n[killed by ${signal}]`
      else if (code !== 0) tail = `\n[exit ${code}]`
      resolveOutput(`${clipped.trimEnd()}${tail}`.trim() || '(no output)')
    })
  })
}

/** Image file extensions accepted by `/image`. */
const IMAGE_TYPES: Readonly<Record<string, ImageMediaType>> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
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
  const fs = ctx.get('fs')
  const cwd = fs === undefined ? process.cwd() : fs.processPath(await fs.resolve('.'))
  const controller = new Controller()
  let current: Agent | undefined
  let detach: () => void = () => undefined
  let quit: () => void = () => undefined

  /** Open a new Session, or resume `resumeId`, and make it the one the interface shows. */
  const open = async (resumeId: SessionId | undefined): Promise<Agent> => {
    const agentOptions: AgentOptions = { ...selection }
    const setup = (agentCtx: Context, created: Agent): void => {
      if (resumeId !== undefined) created.model.select({ ...selection })
      installModelSelection(agentCtx)
    }
    const agent = resumeId === undefined
      ? (await agents.create({ sessionId: brandString<SessionId>(`session-${randomUUID()}`), meta: { cwd }, agentOptions, setup })).agent
      : (await agents.resume({ resumeSessionId: resumeId, agentOptions, setup })).agent
    await agent.whenIdle()
    return agent
  }

  /** Release the shown Session: stop its turn, flush its log, and drop the listeners. */
  const close = async (): Promise<void> => {
    const agent = current
    if (agent === undefined) return
    detach()
    agent.cancel({ kind: 'user' })
    await agent.whenIdle()
    await ctx.get('sessions')?.flush(agent.session)
    current = undefined
  }

  const attach = (agent: Agent): void => {
    current = agent
    controller.reset()
    controller.replay(agent)
    const stops: (() => void)[] = [
      ctx.on('session/event', (session, event) => { if (session === agent.session) controller.applyEvent(event) }),
      ctx.on('agent/assistant-stream', ({ agent: subject, frame }) => { if (subject === agent) controller.applyFrame(frame) }),
      // Due scheduled prompts of this Session are delivered to the Agent shown here.
      ctx.on('schedule/resolve-agent', (sessionId, next) => (sessionId === agent.session.id ? Promise.resolve(agent) : next())),
      // One terminal answerer for the shown Agent: the keyboard decides.
      ctx.on('approval/request', (request, next) => {
        if (request.agent !== agent) return next()
        return new Promise((resolve) => {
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
            answer: (allowed) => { settle(allowed ? 'allowed-once' : 'rejected') },
          })
        })
      }),
    ]
    stops.push(ctx.on('user-questions/request', async (request, next) => {
      if (request.agent !== agent) return next()
      const answers: AskUserQuestionAnswerItem[] = []
      try {
        for (const [index, item] of request.questions.entries()) {
          request.signal?.throwIfAborted()
          const reply = await new Promise<{ selected: string[]; custom?: string } | undefined>((resolve, reject) => {
            const onAbort = (): void => { controller.setQuestion(undefined); reject(request.signal?.reason) }
            request.signal?.addEventListener('abort', onAbort, { once: true })
            controller.setQuestion({
              header: item.header, question: item.question, detail: item.detail,
              options: item.options ?? [], multiSelect: item.multiSelect === true,
              position: request.questions.length > 1 ? `${index + 1}/${request.questions.length}` : undefined,
              answer: (value) => {
                request.signal?.removeEventListener('abort', onAbort)
                controller.setQuestion(undefined)
                resolve(value)
              },
            })
          })
          answers.push(answerItem(item.id, reply))
        }
      } finally {
        controller.setQuestion(undefined)
      }
      return { answers }
    }))
    detach = () => { for (const stop of stops) stop() }
  }

  /** Store a child of the shown Session cut at the boundary `choose` picks, open it, and show it. */
  const forkInto = async (
    choose: (stored: readonly SessionEvent[]) => { boundary: SessionSeq | undefined; draft?: string; missing: string },
  ): Promise<void> => {
    try {
      const parent = current
      if (parent === undefined) throw new Error('no open Session')
      if (parent.status !== 'idle') throw new Error('wait for the running turn to finish, or interrupt it first')
      const query = ctx.get('sessionQuery')
      if (query === undefined) throw new Error('forking requires the sessionQuery service')
      await ctx.get('sessions')?.flush(parent.session)
      using source = await query.observeSession(parent.session.id)
      const stored = await source.data.readEvents(SessionLogOffset(0), source.persistedEventCount ?? SessionLogOffset(source.cursor + 1))
      const picked = choose(stored)
      if (picked.boundary === undefined) throw new Error(picked.missing)
      const childId = brandString<SessionId>(`session-${randomUUID()}`)
      const data = await source.data.fork(childId, { at: picked.boundary, meta: { cwd } })
      const { agent } = await agents.createFromData(data, {
        mode: 'create',
        agentOptions: { ...selection },
        setup: (agentCtx, created) => { created.model.select({ ...selection }); installModelSelection(agentCtx) },
      })
      await agent.whenIdle()
      await close()
      attach(agent)
      controller.notice(`Forked into ${agent.session.id}`)
      if (picked.draft !== undefined) controller.setDraft(picked.draft)
    } catch (error: unknown) {
      controller.notice(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const switchTo = async (resumeId: SessionId | undefined): Promise<void> => {
    try {
      if (current?.status !== 'idle' && current !== undefined) throw new Error('wait for the running turn to finish, or interrupt it first')
      const next = await open(resumeId)
      await close()
      attach(next)
      controller.notice(resumeId === undefined ? `New Session ${next.session.id}` : `Resumed ${next.session.id}`)
    } catch (error: unknown) {
      controller.notice(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const first = await open(config.resume === undefined ? undefined : await resolveResume(ctx, config.resume, cwd))
  if (config.permissionMode !== undefined && permissions !== undefined) permissions.set(first.session, config.permissionMode)
  if (config.approvalPolicy !== undefined) setApprovalPolicy(first.session, config.approvalPolicy)
  attach(first)

  const live = (): Agent => {
    if (current === undefined) throw new Error('no open Session')
    return current
  }

  const requireSchedule = (): NonNullable<Context['schedule']> => {
    const schedule = ctx.get('schedule')
    if (schedule === undefined) throw new Error('scheduling is not composed in this profile')
    return schedule
  }

  const locale = config.locale ?? resolveLocale(undefined, process.env)
  const stagedImages: ImageAttachmentRef[] = []
  const host: CommandHost = {
    locale: () => locale,
    notice: (text, level) => { controller.notice(text, level) },
    clear: () => { controller.clear() },
    interrupt: () => { current?.cancel({ kind: 'user' }) },
    exit: () => { quit() },
    sessionId: () => live().session.id,
    setPermissionMode: (mode) => {
      if (permissions === undefined) throw new Error('permission presets are not composed in this profile')
      permissions.set(live().session, mode)
      controller.notice(`permission preset: ${mode}`)
    },
    setApprovalPolicy: (policy) => {
      if (!APPROVAL_POLICIES.includes(policy as ApprovalPolicy)) throw new Error('approvals must be "ask" or "never"')
      setApprovalPolicy(live().session, policy as ApprovalPolicy)
      controller.notice(`approval policy: ${policy}`)
    },
    permissionModes: () => permissions?.names ?? [],
    attachImage: async (path) => {
      const store = ctx.get('attachments')
      if (store === undefined) throw new Error('no attachment store is composed in this profile')
      const file = resolve(cwd, path.replace(/^["']|["']$/g, ''))
      const mediaType = IMAGE_TYPES[extname(file).toLowerCase()]
      if (mediaType === undefined) throw new Error(`unsupported image type; use ${Object.keys(IMAGE_TYPES).join(', ')}`)
      const [ref] = await store.saveImages([{ data: await readFile(file), mediaType, name: basename(file) }])
      if (ref === undefined) throw new Error('the attachment store returned no reference')
      stagedImages.push(ref)
      controller.setAttachments(stagedImages.length)
      return `Staged ${ref.name ?? basename(file)} (${ref.width}x${ref.height}, ${ref.bytes} bytes); it goes with your next prompt.`
    },
    clearImages: () => {
      const dropped = stagedImages.length
      stagedImages.length = 0
      controller.setAttachments(0)
      return dropped
    },
    shell: async () => {
      controller.setSuspended(true)
      // One frame lets the interface release raw mode and the input stream before the child reads them.
      await new Promise<void>((done) => { setTimeout(done, 100) })
      try {
        await new Promise<void>((done, fail) => {
          const shell = process.env.SHELL ?? '/bin/sh'
          // Without job control the shell stays in this process group, so the terminal is still ours when it exits.
          const args = /(?:^|\/)(?:bash|zsh|sh|dash|ksh)$/.test(shell) ? ['-i', '+m'] : []
          // The interface released raw mode; pausing stdin stops this process from competing with the shell for input.
          process.stdin.pause()
          const child = spawn(shell, args, { cwd, stdio: 'inherit' })
          process.stdout.write('\nShell opened by dsh. Type exit to return.\n')
          child.on('error', fail)
          child.on('close', () => { done() })
        })
      } finally {
        controller.setSuspended(false)
      }
    },
    fetchPage: async (url) => {
      const web = ctx.get('web')
      if (web === undefined) throw new Error('web access is not composed in this profile')
      return formatPage(await web.fetch({ url }, AbortSignal.timeout(60_000)))
    },
    searchWeb: async (query) => {
      const web = ctx.get('web')
      if (web === undefined) throw new Error('web access is not composed in this profile')
      const result = await web.search({ query, maxResults: 8 }, AbortSignal.timeout(60_000))
      return formatSearch(result.content, result.sources)
    },
    runShell: command => runShellCommand(command, cwd),
    statusLines: async () => {
      const agent = live()
      const model = agent.model.current() ?? selection
      const credentials = ctx.get('credentials')
      let key = 'credentials not composed'
      if (credentials !== undefined) key = (await credentials.describe(credentialRef(API_KEY_REF))).configured ? 'API key set' : 'no API key'
      return [
        `session      ${agent.session.id}`,
        `model        ${model.model}  (${model.provider})`,
        `effort       ${model.reasoningEffort ?? 'default'}`,
        `permissions  ${permissions === undefined ? 'unavailable' : permissions.current(agent.session)}`,
        `directory    ${cwd}`,
        `credentials  ${key}`,
      ]
    },
    changes: async (arg) => {
      const service = ctx.get('workspaceChanges')
      if (service === undefined) throw new Error('workspace changes are not composed in this profile')
      const agent = live()
      const latest = agent.session.snapshotEvents().filter(event => event.type === 'workspace/changes').at(-1)
      if (latest === undefined) return ['No file changes recorded in this Session yet.']
      const summary = service.summary(agent.session.id, latest.seq)
      if (summary === undefined) return ['The change summary is no longer available.']
      if (arg === '') return formatChangeList(summary)
      const number = Number(arg)
      if (!Number.isInteger(number) || number < 1 || number > summary.files.length) throw new Error(`usage: /diff [1-${summary.files.length}]`)
      const diff = await service.diff(agent.session.id, latest.seq, number - 1, new AbortController().signal)
      return diff === undefined ? ['The comparison is no longer available.'] : formatDiff(diff)
    },
    stats: () => {
      const stats = ctx.get('sessionProjections')?.stateOf(live().session, 'sessionStats')
      if (!isStats(stats)) throw new Error('session statistics are not composed in this profile')
      return formatStats(stats)
    },
    outline: () => {
      const outline = ctx.get('sessionProjections')?.stateOf(live().session, 'turnOutline')
      const turns = outlineTurns(outline)
      if (turns === undefined) throw new Error('the turn outline is not composed in this profile')
      return formatOutline(turns)
    },
    trajectory: turn => formatTrajectory(trajectoryRows(live().session.snapshotEvents()), turn),
    team: async (toggle) => {
      const teams = ctx.get('agentTeams')
      if (teams === undefined) throw new Error('Agent Team is not composed in this profile')
      const agent = live()
      if (toggle !== undefined) await teams.setEnabled(agent, toggle === 'on')
      if (!teams.isEnabled(agent)) return formatTeam(false, [])
      return formatTeam(true, teams.listTasks(agent))
    },
    listFiles: path => listDirectory(cwd, path),
    openFile: (path, start) => previewFile(cwd, path, start),
    settings: async (line) => {
      const settings = ctx.get('settings')
      if (settings === undefined) throw new Error('settings are not composed in this profile')
      return runSettings(settings, line)
    },
    skills: async (name) => {
      const skills = ctx.get('skills')
      if (skills === undefined) throw new Error('skills are not composed in this profile')
      return formatSkills(await skills.list({ cwd, scope: live() }), name)
    },
    deliverables: () => {
      const rows: DeliveryRow[] = live().session.snapshotEvents().flatMap(event => event.type === 'deliverables/presented'
        ? [{ turn: event.data.turn, files: event.data.files }] : [])
      return formatDeliverables(rows)
    },
    pickReference: async (query) => {
      const resolver = ctx.get('sessionReferenceResolver')
      if (resolver === undefined) throw new Error('Session references are not composed in this profile')
      const found = await resolver.listCandidates(live(), query, 30)
      if (found.length === 0) { controller.notice('No other Sessions match.'); return }
      controller.setPicker({
        title: 'Cite a Session',
        items: found.map(candidate => ({ ...refLabel(candidate), value: candidate.sessionId })),
        onPick: (id) => {
          const chosen = found.find(candidate => candidate.sessionId === id)
          if (chosen === undefined) return
          const mention = formatSessionReferenceMention({ sessionId: chosen.sessionId, label: chosen.displayTitle ?? chosen.label })
          controller.setDraft(`${mention} `)
        },
      })
    },
    mcp: async (line) => {
      const manager = ctx.get('mcpManager')
      if (manager === undefined) throw new Error('the MCP manager is not composed in this profile')
      return runMcp(manager, ctx.get('settings'), line)
    },
    pluginCommand: async (args) => {
      const profile = ctx.get('profileContext')
      if (profile === undefined) throw new Error('the profile location is not available in this process')
      const result = await runPackageCommand(
        { profile: profile.name, dir: profile.dir, installAnchor: profile.installAnchor, cwd: profile.cwd },
        args,
        { ...profile.packageManager, execution: 'service', outputBytes: 16_384, lockWaitMs: 120_000, lookupTimeoutMs: 120_000, idleTimeoutMs: 180_000 },
      )
      const lines = result.output.trimEnd().split('\n').filter(line => line !== '').slice(-40)
      if (result.exitCode !== 0) throw new Error([...lines, `pnpm failed (exit ${result.exitCode}); diagnostics: ${result.logPath}`].join('\n'))
      const changes = args[0] !== undefined && ['add', 'remove', 'rm', 'uninstall', 'install', 'i', 'update', 'up', 'upgrade'].includes(args[0])
      return changes ? [...lines, 'Done. Restart the application for plugin changes to take effect.'] : lines
    },
    feedback: async (line) => {
      const service = ctx.get('messageFeedback')
      if (service === undefined) throw new Error('message feedback is not composed in this profile')
      const agent = live()
      const sessionId = agent.session.id
      const latest = agent.session.snapshotEvents()
        .filter(event => event.type === 'assistant/message' && event.data.interrupted !== true).at(-1)
      const latestId = latest?.type === 'assistant/message' ? latest.data.message.id : undefined
      const fail = (error: { readonly code: string }): never => { throw new Error(`feedback was refused: ${error.code}`) }
      return runFeedback({
        list: async () => {
          const result = await service.list({ sessionId })
          return result.value.items
        },
        put: async (messageId, rating, note, ifVersion) => {
          const result = await service.put({
            sessionId,
            messageId: brandString<MessageId>(messageId),
            rating,
            ifVersion: ifVersion === null ? null : brandString<MessageFeedbackVersion>(ifVersion),
            ...note === undefined ? {} : { note },
          })
          if (!result.ok) fail(result.error)
        },
        remove: async (messageId, ifVersion) => {
          const result = await service.delete({
            sessionId,
            messageId: brandString<MessageId>(messageId),
            ifVersion: brandString<MessageFeedbackVersion>(ifVersion),
          })
          if (!result.ok) fail(result.error)
        },
      }, latestId, line)
    },
    stagedImages: () => stagedImages.map(ref => ref.name ?? ref.attachmentId),
    listPlugins: () => {
      const loader = ctx.get('loader')
      if (loader === undefined) return []
      return [...loader.entries()].filter(entry => entry.options.group !== true && entry.options.name !== undefined)
        .map(entry => `${entry.disabled ? '○' : '●'} ${entry.options.name}${entry.disabled ? '  (disabled)' : ''}`)
    },
    selectModel: (id) => {
      const llm = ctx.get('llm')
      if (llm === undefined) throw new Error('no model catalog is composed in this profile')
      const provider = live().model.current()?.provider ?? selection.provider
      const choose = (model: string): void => {
        live().model.select({ provider, model })
        controller.notice(`model: ${model}`)
      }
      if (id !== '') { choose(id); return }
      void llm.listModels(provider).then((models) => {
        if (models.length === 0) { controller.notice('The provider advertises no model list; use /model <id>.'); return }
        controller.setPicker({
          title: 'Choose a model',
          items: models.map(m => ({ label: m.name, ...m.description === undefined ? {} : { detail: m.description }, value: m.id })),
          onPick: choose,
        })
      }).catch((error: unknown) => { controller.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
    selectEffort: (id) => {
      const llm = ctx.get('llm')
      if (llm === undefined) throw new Error('no model catalog is composed in this profile')
      const agent = live()
      const chosen = agent.model.current() ?? selection
      const apply = (effort: string): void => {
        agent.model.select({ provider: chosen.provider, model: chosen.model, reasoningEffort: brandString<ReasoningEffortId>(effort) })
        controller.notice(`reasoning effort: ${effort}`)
      }
      if (id !== '') { apply(id); return }
      void llm.resolveModelInfo(chosen.provider, chosen.model).then((info) => {
        const efforts = info.reasoning?.efforts ?? []
        if (efforts.length === 0) { controller.notice(`${chosen.model} has no selectable reasoning effort.`); return }
        controller.setPicker({
          title: `Reasoning effort for ${chosen.model}`,
          items: efforts.map(e => ({ label: e.name, ...e.description === undefined ? {} : { detail: e.description }, value: e.id })),
          onPick: apply,
        })
      }).catch((error: unknown) => { controller.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
    listJobs: () => (ctx.get('jobs')?.list(live().session.id) ?? [])
      .map(j => `${j.id}  ${j.status}${j.progress === undefined ? '' : ` (${j.progress})`}  ${j.label}`),
    killJob: (id) => {
      const jobs = ctx.get('jobs')
      if (jobs === undefined) throw new Error('background jobs are not composed in this profile')
      controller.notice(jobs.kill(brandString<JobId>(id), live().session.id) === 'requested' ? `Stopping ${id}` : `${id} already finished`)
    },
    listAgents: async () => {
      const subagents = ctx.get('subagents')
      if (subagents === undefined) throw new Error('subagents are not composed in this profile')
      const rows = await subagents.listDescendants(live().session.id)
      return rows.map((row) => {
        if (row.kind === 'diagnostic') return `${row.id}  unreadable`
        const name = 'name' in row ? row.name : undefined
        return `${'  '.repeat(row.depth - 1)}${name ?? row.label ?? row.id}  ${row.activity}  ${row.id}`
      })
    },
    renameSession: (title) => {
      const titles = ctx.get('sessionTitle')
      if (titles === undefined) throw new Error('session titles are not composed in this profile')
      titles.rename(live().session, title)
      controller.notice(`title: ${title}`)
    },
    exportTranscript: async (path) => {
      const file = resolve(cwd, path === '' ? `${live().session.id}.md` : path)
      await writeFile(file, controller.toMarkdown(), { flag: 'wx' })
      return file
    },
    exportLog: async (path) => {
      const file = resolve(cwd, path === '' ? `${live().session.id}.jsonl` : path)
      await writeFile(file, `${live().session.snapshotEvents().map(event => JSON.stringify(event)).join('\n')}\n`, { flag: 'wx' })
      return file
    },
    quote: (n) => {
      const messages = controller.snapshot().entries.filter(entry => entry.kind === 'user' || entry.kind === 'assistant').slice(-10).reverse()
      if (n === undefined) {
        return messages.map((entry, i) => `${i + 1}  ${entry.kind === 'user' ? 'you' : 'assistant'}: ${clip(entry.text)}`)
      }
      const entry = messages[n - 1]
      if (entry === undefined) throw new Error(`there are only ${messages.length} recent messages; run /quote to list them`)
      controller.setDraft(`${entry.text.split('\n').map(line => `> ${line}`).join('\n')}\n\n`)
      return []
    },
    login: () => {
      const credentials = ctx.get('credentials')
      if (credentials === undefined) throw new Error('credentials are not composed in this profile')
      controller.setSecret({
        title: 'DeepSeek API key',
        onSubmit: (value) => {
          credentials.set(credentialRef(API_KEY_REF), value)
            .then(() => { controller.notice('API key saved.') })
            .catch((error: unknown) => { controller.notice(error instanceof Error ? error.message : String(error), 'error') })
        },
      })
    },
    loginStatus: async () => {
      const credentials = ctx.get('credentials')
      if (credentials === undefined) throw new Error('credentials are not composed in this profile')
      const info = await credentials.describe(credentialRef(API_KEY_REF))
      if (!info.configured) return 'No API key. Run /login or set DEEPSEEK_API_KEY.'
      const detail = [info.source ?? 'unknown source', info.masked].filter(part => part !== undefined).join(', ')
      return `API key set (${detail})`
    },
    logout: async () => {
      const credentials = ctx.get('credentials')
      if (credentials === undefined) throw new Error('credentials are not composed in this profile')
      await credentials.unset(credentialRef(API_KEY_REF))
      return 'Stored API key removed.'
    },
    scheduleList: async () => {
      const result = await requireSchedule().list({ limit: 50 })
      return result.items.map(t => `${t.id}  ${t.status}  ${t.title}  next ${t.scheduledAt}`)
    },
    scheduleAdd: async (text) => {
      const parsed = parseScheduleAdd(text, Intl.DateTimeFormat().resolvedOptions().timeZone)
      const created = await requireSchedule().create({
        title: titleOf(parsed.prompt), prompt: parsed.prompt, timing: parsed.timing,
        target: { kind: 'session', sessionId: live().session.id },
      }, live().session.id)
      return `Scheduled ${created.id} for ${created.scheduledAt}`
    },
    scheduleChange: async (action, id) => {
      const schedule = requireSchedule()
      const taskId = ScheduleId(id)
      if (action === 'run') {
        const ran = await schedule.run({ id: taskId })
        return 'code' in ran ? `${id}: ${ran.code}` : `Ran ${id}`
      }
      const edited = await schedule.edit(action === 'rm'
        ? { id: taskId, action: 'delete' }
        : { id: taskId, action: 'update', patch: { active: action === 'resume' } }, live().session.id)
      if ('code' in edited) return `${id}: ${edited.code}`
      if (action === 'rm') return `Deleted ${id}`
      return `${action === 'pause' ? 'Paused' : 'Resumed'} ${id}`
    },
    fork: () => {
      void forkInto(stored => ({ boundary: afterLatestTurn(stored), missing: 'Nothing to fork yet: no turn has finished.' }))
    },
    rewind: () => {
      const query = ctx.get('sessionQuery')
      const parent = current
      if (query === undefined || parent === undefined) throw new Error('rewinding requires the sessionQuery service')
      void (async () => {
        await ctx.get('sessions')?.flush(parent.session)
        using source = await query.observeSession(parent.session.id)
        const stored = await source.data.readEvents(SessionLogOffset(0), source.persistedEventCount ?? SessionLogOffset(source.cursor + 1))
        const points = rewindPoints(stored)
        if (points.length === 0) { controller.notice('No earlier prompts to rewind to.'); return }
        controller.setPicker({
          title: 'Rewind to before which prompt?',
          items: points.map(p => ({ label: (p.text.split('\n')[0] ?? '').slice(0, 80), value: String(p.startSeq) })).reverse(),
          onPick: (value) => {
            const point = points.find(p => String(p.startSeq) === value)
            if (point === undefined) return
            void forkInto(() => ({ boundary: beforeTurn(point.startSeq), draft: point.text, missing: 'Cannot rewind before the first turn.' }))
          },
        })
      })().catch((error: unknown) => { controller.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
    pickSession: () => {
      const query = ctx.get('sessionQuery')
      if (query === undefined) throw new Error('the sessionQuery service is not composed in this profile')
      void query.listSessions().then(async (records) => {
        const here = records.filter(r => r.header.cwd === cwd && r.header.origin !== 'subagent' && r.header.id !== current?.session.id && !r.live)
          .slice(0, 30)
        if (here.length === 0) { controller.notice('No earlier Sessions in this directory.'); return }
        const titles = await query.readTitleSnapshots(here.map(r => r.header.id))
        const titleOf = new Map(titles.flatMap(t => t.status === 'fulfilled' && t.value.title !== undefined
          ? [[t.sessionId, t.value.title.title] as const] : []))
        controller.setPicker({
          title: 'Resume a Session',
          items: here.map(r => ({ label: titleOf.get(r.header.id) ?? r.header.id, detail: when(r.header.createdAt), value: r.header.id })),
          onPick: (id) => { void switchTo(brandString<SessionId>(id)) },
        })
      }).catch((error: unknown) => { controller.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
    newSession: () => { void switchTo(undefined) },
    remoteCommands: () => current === undefined ? [] : ctx.get('commands')?.list(current)
      .map(c => ({ name: c.name, summary: c.description })) ?? [],
  }
  const slashCommands = (): readonly { name: string; summary: string }[] => [
    ...COMMANDS.map(c => ({ name: c.name, summary: summaryOf(locale, c.name, c.summary) })),
    ...host.remoteCommands().filter(r => !COMMANDS.some(c => c.name === r.name)),
  ].sort((a, b) => a.name < b.name ? -1 : 1)
  /** Run a command another plugin registered and show its settled result. */
  const runPluginCommand = async (line: string): Promise<boolean> => {
    const commands = ctx.get('commands')
    if (commands === undefined || current === undefined) return false
    const execution = await commands.execute(current, line, [], new AbortController().signal)
    if (execution === undefined) return false
    const { result } = execution
    if (result.text !== undefined && result.text !== '') controller.notice(result.text, result.kind === 'error' ? 'error' : 'info')
    return true
  }
  const submit = (text: string): void => {
    if (text.startsWith('!')) {
      const command = text.slice(1).trim()
      if (command === '') { controller.notice('usage: !<shell command>', 'error'); return }
      controller.notice(`$ ${command}`)
      host.runShell(command).then((output) => { controller.notice(output) })
        .catch((error: unknown) => { controller.notice(error instanceof Error ? error.message : String(error), 'error') })
      return
    }
    if (text.startsWith('/')) {
      if (runSlash(host, text)) return
      runPluginCommand(text).then((handled) => {
        if (!handled) controller.notice(`Unknown command ${text.split(/\s+/)[0]}. Type /help.`, 'error')
      }).catch((error: unknown) => { controller.notice(error instanceof Error ? error.message : String(error), 'error') })
      return
    }
    const images = stagedImages.splice(0).map(attachment => ({ type: 'image' as const, attachment }))
    controller.setAttachments(0)
    live().followup(createUserMessage({ content: [...images, { type: 'text', text }], source: { kind: 'user' } }))
  }
  const completeFiles = async (query: string, quoted: boolean, signal: AbortSignal): Promise<readonly Suggestion[]> => {
    const files = ctx.get('fileReferences')
    if (files === undefined || current === undefined) return []
    const found = await files.list(current, query, signal)
    return found.flatMap((candidate) => {
      const insert = formatFileMention(candidate, quoted)
      if (insert === undefined) return []
      const isDirectory = candidate.kind === 'directory'
      return [{ label: isDirectory ? `${candidate.path}/` : candidate.path, insert, finish: !isDirectory }]
    })
  }

  const app = render(createElement(App, {
    controller, locale, onSubmit: submit, onInterrupt: host.interrupt, slashCommands, completeFiles,
    status: () => ({ model: current?.model.current()?.model ?? selection.model, cwd, images: stagedImages.length }),
  }), { exitOnCtrlC: false })
  quit = () => { app.unmount() }
  if (config.prompt !== undefined) submit(config.prompt)

  try {
    await app.waitUntilExit()
  } finally {
    const id = current?.session.id
    await close()
    if (id !== undefined) process.stdout.write(`\nResume with: dsh --profile tui --resume ${id}\n`)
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
