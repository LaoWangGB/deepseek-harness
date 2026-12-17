/**
 * Terminal transcript state: a framework-free store that folds Session events
 * and live Assistant stream frames into display entries. The same fold serves
 * live events and the replay of a resumed Session, so the transcript is always
 * reconstructable from the log.
 * @module @deepseek-ai/dsh-tui/controller
 */

import type { Agent, AssistantStreamFrame } from '@deepseek-ai/dsh-agent'
import { extractTextContent } from '@deepseek-ai/dsh-llm/message'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-tool-todo'

/** One rendered transcript row. */
export type Entry =
  | { readonly kind: 'user'; readonly id: number; readonly text: string }
  | { readonly kind: 'assistant'; readonly id: number; readonly text: string }
  | { readonly kind: 'reasoning'; readonly id: number; readonly text: string }
  | {
    readonly kind: 'tool'
    readonly id: number
    readonly callId: string
    readonly name: string
    readonly args: string
    readonly result?: string
    readonly isError?: boolean
  }
  | { readonly kind: 'notice'; readonly id: number; readonly text: string; readonly level: 'info' | 'error' }

/** A pending permission question awaiting a keypress. */
export interface PendingApproval {
  readonly toolName: string
  readonly reason: string | undefined
  /** Settle the question; the answerer owns the outcome vocabulary. */
  readonly answer: (allowed: boolean) => void
}

/** A masked single-line prompt for a secret value. */
export interface SecretPrompt {
  readonly title: string
  /** Called with the typed value; empty input is not submitted. */
  readonly onSubmit: (value: string) => void
}

/** One item of the model's todo list. */
export interface Todo {
  readonly content: string
  readonly status: 'pending' | 'in_progress' | 'completed'
}

/** One question the model asked, shown as a modal. */
export interface PendingQuestion {
  readonly header: string | undefined
  readonly question: string
  readonly detail: string | undefined
  readonly options: readonly { readonly label: string; readonly description?: string }[]
  readonly multiSelect: boolean
  /** "2/3" when the request carries several questions. */
  readonly position: string | undefined
  /** Settle with the chosen labels and optional typed text; undefined when skipped. */
  readonly answer: (reply: { selected: string[]; custom?: string } | undefined) => void
}

/** A modal list the user picks one item from. */
export interface Picker {
  readonly title: string
  readonly items: readonly { readonly label: string; readonly detail?: string; readonly value: string }[]
  /** Called with the chosen value; not called when the picker is dismissed. */
  readonly onPick: (value: string) => void
}

/** Immutable snapshot read by the renderer. */
export interface ControllerState {
  /** Committed rows, oldest first. */
  readonly entries: readonly Entry[]
  /** In-flight assistant text and reasoning not yet committed to the log. */
  readonly live: { readonly text: string; readonly reasoning: string }
  readonly status: 'idle' | 'running'
  readonly approval: PendingApproval | undefined
  readonly picker: Picker | undefined
  readonly question: PendingQuestion | undefined
  readonly secret: SecretPrompt | undefined
  /** Text to place in the prompt box once; `nonce` distinguishes repeated identical drafts. */
  readonly draft: { readonly text: string; readonly nonce: number } | undefined
  /** Latest todo list written by the model; empty when none. */
  readonly todos: readonly Todo[]
  /** True while a child program owns the terminal; the interface draws nothing and reads no keys. */
  readonly suspended: boolean
  /** Tool calls that have no result yet; shown outside the transcript because committed rows never change. */
  readonly pending: readonly Extract<Entry, { kind: 'tool' }>[]
  /** Number of images staged for the next prompt. */
  readonly attachments: number
  /** Increments when the transcript is replaced, so the renderer reprints it. */
  readonly epoch: number
  /** Input tokens of the latest request, when the provider reported usage. */
  readonly turns: number
}

/** Store folding Session events and stream frames into {@link ControllerState}. */
export class Controller {
  private state: ControllerState = {
    entries: [], live: { text: '', reasoning: '' }, status: 'idle', approval: undefined, picker: undefined, question: undefined, secret: undefined, draft: undefined, todos: [], pending: [], suspended: false, attachments: 0, epoch: 0, turns: 0,
  }

  private nextId = 1
  private readonly listeners = new Set<() => void>()

  /**
   * Read the current state.
   * @returns the current immutable snapshot.
   */
  snapshot = (): ControllerState => this.state

  /**
   * Observe state changes.
   * @param listener - called after every change.
   * @returns a disposer.
   */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private set(patch: Partial<ControllerState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  /**
   * Append a local notice that is not part of the Session log.
   * @param text - message shown to the user.
   * @param level - presentation level.
   */
  notice(text: string, level: 'info' | 'error' = 'info'): void {
    this.set({ entries: [...this.state.entries, { kind: 'notice', id: this.nextId++, text, level }] })
  }

  /** Drop every row, for `/clear`. The Session log is unchanged. */
  clear(): void {
    this.set({ entries: [], live: { text: '', reasoning: '' }, epoch: this.state.epoch + 1 })
  }

  /** Forget the transcript and per-Session state when the Session changes. */
  reset(): void {
    this.set({ entries: [], live: { text: '', reasoning: '' }, status: 'idle', approval: undefined, question: undefined, secret: undefined, todos: [], pending: [], turns: 0, epoch: this.state.epoch + 1 })
  }

  /**
   * Hand the terminal to a child program, or take it back.
   * @param suspended - true while the child runs.
   */
  setSuspended(suspended: boolean): void {
    this.set({ suspended })
  }

  /**
   * Show how many images are staged for the next prompt.
   * @param count - staged image count.
   */
  setAttachments(count: number): void {
    this.set({ attachments: count })
  }

  /**
   * Put text in the prompt box, replacing what is typed.
   * @param text - the draft prompt.
   */
  setDraft(text: string): void {
    this.set({ draft: { text, nonce: (this.state.draft?.nonce ?? 0) + 1 } })
  }

  /**
   * Show or clear the masked secret prompt.
   * @param secret - the prompt, or undefined once settled.
   */
  setSecret(secret: SecretPrompt | undefined): void {
    this.set({ secret })
  }

  /**
   * Show or clear the pending question.
   * @param question - the question, or undefined once settled.
   */
  setQuestion(question: PendingQuestion | undefined): void {
    this.set({ question })
  }

  /**
   * Show or dismiss the modal list.
   * @param picker - the list, or undefined to close it.
   */
  setPicker(picker: Picker | undefined): void {
    this.set({ picker })
  }

  /**
   * Show or clear the pending permission question.
   * @param approval - the question, or undefined once settled.
   */
  setApproval(approval: PendingApproval | undefined): void {
    this.set({ approval })
  }

  /**
   * Fold one durable Session event into the transcript.
   * @param event - event from the live feed or a replay.
   */
  applyEvent(event: SessionEvent): void {
    const entries = this.state.entries
    switch (event.type) {
      case 'user/message': {
        // Injected context (skills, runtime facts) is model-visible but not conversation the user typed.
        // Scheduled prompts come from the Schedule plugin, whose source kind is not part of this package's types.
        const sourceKind: string = event.data.source.kind
        if (sourceKind !== 'user' && sourceKind !== 'schedule') return
        const images = event.data.content.flatMap(block => (block.type === 'image' ? [`[image: ${block.attachment.name ?? 'image'}]`] : []))
        const label = sourceKind === 'schedule' ? ['[scheduled]'] : []
        const text = [...label, ...images, extractTextContent(event.data.content)].filter(part => part !== '').join('\n')
        if (text !== '') this.set({ entries: [...entries, { kind: 'user', id: this.nextId++, text }] })
        return
      }
      case 'assistant/message': {
        const text = extractTextContent(event.data.message.content)
        const next = [...entries]
        if (this.state.live.reasoning !== '') next.push({ kind: 'reasoning', id: this.nextId++, text: this.state.live.reasoning })
        if (text !== '') next.push({ kind: 'assistant', id: this.nextId++, text })
        this.set({ entries: next, live: { text: '', reasoning: '' } })
        return
      }
      case 'tool/call':
        this.set({
          pending: [...this.state.pending, {
            kind: 'tool', id: this.nextId++, callId: event.data.callId, name: event.data.name, args: event.data.arguments,
          }],
        })
        return
      case 'tool/result': {
        const callId = event.data.message.toolCallId
        const result = extractTextContent(event.data.message.content)
        const isError = event.data.message.isError === true
        const call = this.state.pending.find(entry => entry.callId === callId)
        if (call === undefined) return
        this.set({
          entries: [...entries, { ...call, result, isError }],
          pending: this.state.pending.filter(entry => entry.callId !== callId),
        })
        return
      }
      case 'todo/write':
        this.set({ todos: event.data.todos })
        return
      case 'turn/start':
        this.set({ status: 'running', turns: this.state.turns + 1 })
        return
      case 'turn/end':
        this.set({
          status: 'idle',
          live: { text: '', reasoning: '' },
          entries: [...entries, ...this.state.pending.map(call => ({ ...call, result: '(no result)', isError: true }))],
          pending: [],
        })
        if (event.data.reason.kind === 'error') this.notice(`${event.data.reason.error.code}: ${event.data.reason.error.message}`, 'error')
        if (event.data.reason.kind === 'aborted') this.notice('Interrupted.')
        return
      default:
        return
    }
  }

  /**
   * Fold one live Assistant stream frame; chunks never enter the log.
   * @param frame - frame from `agent/assistant-stream`.
   */
  applyFrame(frame: AssistantStreamFrame): void {
    if (frame.type === 'start' || frame.type === 'end') return
    const chunk = frame.chunk
    if (chunk.type === 'text-delta') {
      this.set({ live: { ...this.state.live, text: this.state.live.text + chunk.text } })
    } else if (chunk.type === 'reasoning-delta') {
      this.set({ live: { ...this.state.live, reasoning: this.state.live.reasoning + chunk.text } })
    }
  }

  /**
   * Render the visible transcript as Markdown.
   * @returns Markdown text; notices are omitted because they are not part of the Session.
   */
  toMarkdown(): string {
    const parts: string[] = []
    for (const entry of this.state.entries) {
      switch (entry.kind) {
        case 'user': parts.push(`## User\n\n${entry.text}`); break
        case 'assistant': parts.push(`## Assistant\n\n${entry.text}`); break
        case 'reasoning': parts.push(`<details><summary>Reasoning</summary>\n\n${entry.text}\n\n</details>`); break
        case 'tool':
          parts.push(`### Tool: ${entry.name}\n\n\`\`\`json\n${entry.args}\n\`\`\`${entry.result === undefined ? '' : `\n\n\`\`\`text\n${entry.result}\n\`\`\``}`)
          break
        case 'notice': break
      }
    }
    return `${parts.join('\n\n')}\n`
  }

  /**
   * Replay the durable history of a resumed Session.
   * @param agent - the resumed Agent.
   */
  replay(agent: Agent): void {
    for (const event of agent.session.snapshotEvents()) this.applyEvent(event)
  }
}
