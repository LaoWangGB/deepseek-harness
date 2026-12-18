/**
 * Slash commands of the terminal app. Each command runs against a narrow
 * {@link CommandHost}, so the table is testable without a terminal.
 * @module @deepseek-ai/dsh-tui/commands
 */

import { summaryOf, type Locale } from './locale.ts'

/** Actions a command may take on the running application. */
export interface CommandHost {
  /** Interface language. */
  locale(): Locale
  /** Show a local notice. */
  notice(text: string, level?: 'info' | 'error'): void
  /** Clear the visible transcript. */
  clear(): void
  /** Interrupt the running turn. */
  interrupt(): void
  /** Leave the application. */
  exit(): void
  /** Current Session id. */
  sessionId(): string
  /** Switch permission preset; rejects an unknown name. */
  setPermissionMode(name: string): void
  /** Switch approval policy. */
  setApprovalPolicy(policy: string): void
  /** Open the model list, or select `id` directly when given. */
  selectModel(id: string): void
  /** Open the reasoning-effort list, or select `id` directly when given. */
  selectEffort(id: string): void
  /** One line per background job of this Session. */
  listJobs(): readonly string[]
  /** Ask a background job to stop. */
  killJob(id: string): void
  /** One line per subagent under this Session. */
  listAgents(): Promise<readonly string[]>
  /** Set the Session title. */
  renameSession(title: string): void
  /** Write the visible transcript as Markdown; returns the file written. */
  exportTranscript(path: string): Promise<string>
  /** Write the raw Session log as JSON lines; returns the file written. */
  exportLog(path: string): Promise<string>
  /** Put the n-th most recent message of the transcript, or a list of recent messages when `n` is undefined, in the prompt. */
  quote(n: number | undefined): readonly string[]
  /** Prompt for the API key with hidden input and store it. */
  login(): void
  /** Report whether an API key is configured and where it comes from. */
  loginStatus(): Promise<string>
  /** Remove the stored API key. */
  logout(): Promise<string>
  /** One line per scheduled task. */
  scheduleList(): Promise<readonly string[]>
  /** Create a task delivering to this Session; `text` is the words after `/schedule add`. */
  scheduleAdd(text: string): Promise<string>
  /** Pause, resume, delete, or run a task now. */
  scheduleChange(action: 'pause' | 'resume' | 'rm' | 'run', id: string): Promise<string>
  /** Stage an image file for the next prompt; returns a confirmation line. */
  attachImage(path: string): Promise<string>
  /** Drop every staged image; returns how many were dropped. */
  clearImages(): number
  /** Run a shell command typed by the user, outside the model and its sandbox; resolves to the combined output. */
  runShell(command: string): Promise<string>
  /** Settings summary: model, effort, permission preset, approval policy, directory, key source. */
  statusLines(): Promise<readonly string[]>
  /** File changes of the latest finished turn; `arg` is empty for the list or a file number for its diff. */
  changes(arg: string): Promise<readonly string[]>
  /** Whole-log statistics lines. */
  stats(): readonly string[]
  /** Turn outline lines. */
  outline(): readonly string[]
  /** Event ledger lines, optionally for one turn. */
  trajectory(turn: number | undefined): readonly string[]
  /** Agent Team board lines; `toggle` switches Team mode first. */
  team(toggle: 'on' | 'off' | undefined): Promise<readonly string[]>
  /** List a directory (empty path means the working directory). */
  listFiles(path: string): Promise<readonly string[]>
  /** Preview a text file from a 1-based line. */
  openFile(path: string, start: number): Promise<readonly string[]>
  /** Run the words after `/settings`; resolves to the lines to show. */
  settings(line: string): Promise<readonly string[]>
  /** Skill catalog, or one skill in detail. */
  skills(name: string): Promise<readonly string[]>
  /** Files the model presented in this Session. */
  deliverables(): readonly string[]
  /** Open a picker of other Sessions; the choice becomes an `@` mention in the prompt box. */
  pickReference(query: string): Promise<void>
  /** Run the words after `/mcp`; resolves to the lines to show. */
  mcp(line: string): Promise<readonly string[]>
  /** Run a package-manager operation on this profile (`add <pkg>`, `remove <pkg>`, …); resolves to the output lines. */
  pluginCommand(args: readonly string[]): Promise<readonly string[]>
  /** Run the words after `/feedback`; resolves to the lines to show. */
  feedback(line: string): Promise<readonly string[]>
  /** Run an interactive shell in the working directory until it exits. */
  shell(): Promise<void>
  /** Fetch a URL and return its text lines. */
  fetchPage(url: string): Promise<readonly string[]>
  /** Run a web search and return the result lines. */
  searchWeb(query: string): Promise<readonly string[]>
  /** Names of the staged images. */
  stagedImages(): readonly string[]
  /** One line per plugin the loader reports for this process. */
  listPlugins(): readonly string[]
  /** Continue in a new Session that keeps everything through the latest finished turn. */
  fork(): void
  /** Pick an earlier prompt; continue in a new Session cut before it, with the prompt back in the input. */
  rewind(): void
  /** Open the list of earlier Sessions of this directory. */
  pickSession(): void
  /** Start a new Session. */
  newSession(): void
  /** Commands other plugins registered (goal, compact, plan, …), run through the commands service. */
  remoteCommands(): readonly { readonly name: string; readonly summary: string }[]
  /** Names of the configured permission presets. */
  permissionModes(): readonly string[]
}

/** One slash command. */
export interface SlashCommand {
  readonly name: string
  readonly summary: string
  run(host: CommandHost, args: string): void
}

/** The command table; `/help` lists it. */
export const COMMANDS: readonly SlashCommand[] = [
  {
    name: 'help',
    summary: 'list commands',
    run: host => host.notice([...COMMANDS, ...host.remoteCommands().filter(r => !COMMANDS.some(c => c.name === r.name))]
      .map(c => `/${c.name}  ${'summary' in c ? summaryOf(host.locale(), c.name, c.summary) : ''}`).join('\n')),
  },
  { name: 'clear', summary: 'clear the screen (the Session log is kept)', run: host => host.clear() },
  { name: 'session', summary: 'show the Session id for --resume', run: host => host.notice(host.sessionId()) },
  { name: 'model', summary: 'choose the model: /model [id]', run: (host, args) => { host.selectModel(args.trim()) } },
  { name: 'effort', summary: 'choose reasoning effort: /effort [id]', run: (host, args) => { host.selectEffort(args.trim()) } },
  {
    name: 'jobs',
    summary: 'list background jobs, or stop one: /jobs kill <id>',
    run: (host, args) => {
      const [verb, id] = args.trim().split(/\s+/)
      if (verb === 'kill' && id !== undefined) { host.killJob(id); return }
      const lines = host.listJobs()
      host.notice(lines.length === 0 ? 'No background jobs.' : lines.join('\n'))
    },
  },
  {
    name: 'agents',
    summary: 'list subagents of this Session',
    run: (host) => {
      void host.listAgents().then((lines) => { host.notice(lines.length === 0 ? 'No subagents.' : lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'rename',
    summary: 'set the Session title: /rename <title>',
    run: (host, args) => {
      if (args.trim() === '') throw new Error('usage: /rename <title>')
      host.renameSession(args.trim())
    },
  },
  {
    name: 'export',
    summary: 'save the transcript as Markdown, or the raw Session log as JSON lines: /export [file] | /export log [file]',
    run: (host, args) => {
      const [first, ...rest] = args.trim().split(/\s+/)
      const save = first === 'log' ? host.exportLog(rest.join(' ')) : host.exportTranscript(args.trim())
      void save.then((file) => { host.notice(`Saved ${file}`) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'quote',
    summary: 'quote an earlier message into the prompt: /quote [n]',
    run: (host, args) => {
      const word = args.trim()
      const n = word === '' ? undefined : Number(word)
      if (n !== undefined && (!Number.isInteger(n) || n < 1)) throw new Error('usage: /quote [n]')
      const lines = host.quote(n)
      if (lines.length > 0) host.notice(lines.join('\n'))
    },
  },
  {
    name: 'login',
    summary: 'store the DeepSeek API key (hidden input); /login status shows its state',
    run: (host, args) => {
      if (args.trim() !== 'status') { host.login(); return }
      void host.loginStatus().then((text) => { host.notice(text) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'logout',
    summary: 'remove the stored DeepSeek API key',
    run: (host) => {
      void host.logout().then((text) => { host.notice(text) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'schedule',
    summary: 'timed prompts: /schedule [add in|every|daily|weekly|cron …] [pause|resume|run|rm <id>]',
    run: (host, args) => {
      const [verb = '', ...rest] = args.trim().split(/\s+/)
      const fail = (error: unknown): void => { host.notice(error instanceof Error ? error.message : String(error), 'error') }
      if (verb === 'add') { host.scheduleAdd(rest.join(' ')).then((text) => { host.notice(text) }).catch(fail); return }
      if ((verb === 'pause' || verb === 'resume' || verb === 'rm' || verb === 'run') && rest[0] !== undefined) {
        host.scheduleChange(verb, rest[0]).then((text) => { host.notice(text) }).catch(fail)
        return
      }
      if (verb !== '' && verb !== 'list') throw new Error('usage: /schedule [list] | add <in|every|daily|weekly|cron> <when> <prompt> | pause|resume|run|rm <id>')
      host.scheduleList().then((lines) => { host.notice(lines.length === 0 ? 'No scheduled tasks.' : lines.join('\n')) }).catch(fail)
    },
  },
  {
    name: 'image',
    summary: 'attach an image to the next prompt: /image <path> | /image clear',
    run: (host, args) => {
      const arg = args.trim()
      if (arg === 'clear') { host.notice(`Dropped ${host.clearImages()} staged image(s).`); return }
      if (arg === '') {
        const names = host.stagedImages()
        host.notice(names.length === 0 ? 'No staged images. Usage: /image <path>' : `Staged: ${names.join(', ')}`)
        return
      }
      host.attachImage(arg).then((text) => { host.notice(text) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'status',
    summary: 'show model, effort, permissions, approval policy, directory, and key source',
    run: (host) => {
      host.statusLines().then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'diff',
    summary: 'files changed in the latest turn: /diff [file number]',
    run: (host, args) => {
      host.changes(args.trim()).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  { name: 'stats', summary: 'turn, step, and timing totals of this Session', run: host => host.notice(host.stats().join('\n')) },
  { name: 'outline', summary: 'first prompt and final answer of every turn', run: host => host.notice(host.outline().join('\n')) },
  {
    name: 'trajectory',
    summary: 'event ledger with timing: /trajectory [turn]',
    run: (host, args) => {
      const word = args.trim()
      const turn = word === '' ? undefined : Number(word)
      if (turn !== undefined && !Number.isInteger(turn)) throw new Error('usage: /trajectory [turn]')
      host.notice(host.trajectory(turn).join('\n'))
    },
  },
  {
    name: 'team',
    summary: 'Agent Team task board: /team [on|off]',
    run: (host, args) => {
      const word = args.trim()
      if (word !== '' && word !== 'on' && word !== 'off') throw new Error('usage: /team [on|off]')
      host.team(word === '' ? undefined : word).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'files',
    summary: 'list a directory: /files [path]',
    run: (host, args) => {
      host.listFiles(args.trim()).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'open',
    summary: 'preview a text file: /open <path> [first line]',
    run: (host, args) => {
      const words = args.trim().split(/\s+/)
      const last = words.at(-1) ?? ''
      const hasLine = words.length > 1 && /^\d+$/.test(last)
      const path = (hasLine ? words.slice(0, -1) : words).join(' ')
      if (path === '') throw new Error('usage: /open <path> [first line]')
      host.openFile(path, hasLine ? Number(last) : 1).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'settings',
    summary: 'view or edit plugin settings: /settings [entry] | set <entry> <path> <value> | unset <entry> <path>',
    run: (host, args) => {
      host.settings(args).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'skills',
    summary: 'list skills, or show one: /skills [name]',
    run: (host, args) => {
      host.skills(args.trim()).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'deliverables',
    summary: 'files the model presented in this Session',
    run: host => host.notice(host.deliverables().join('\n')),
  },
  {
    name: 'ref',
    summary: 'cite another Session in your prompt: /ref [search]',
    run: (host, args) => {
      host.pickReference(args.trim())
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'mcp',
    summary: 'MCP servers: /mcp [add <name> <cmd…|url> | rm|restart|signout|auth <name>]',
    run: (host, args) => {
      host.mcp(args).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'plugin',
    summary: 'install or remove plugins with pnpm arguments: /plugin add <package> | remove <package> | ls (restart to apply)',
    run: (host, args) => {
      const words = args.trim().split(/\s+/).filter(word => word !== '')
      if (words.length === 0) throw new Error('usage: /plugin add <package> | remove <package> | ls')
      host.notice(`Running pnpm ${words.join(' ')} …`)
      host.pluginCommand(words).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'feedback',
    summary: 'rate the latest answer: /feedback [up|down [note] | clear]',
    run: (host, args) => {
      host.feedback(args).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'shell',
    summary: 'open an interactive shell in the working directory; exit returns here',
    run: (host) => {
      host.shell().catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'web',
    summary: 'fetch a page as text: /web <url>',
    run: (host, args) => {
      const url = args.trim()
      if (!/^https?:\/\/\S+$/.test(url)) throw new Error('usage: /web <http(s) url>')
      host.fetchPage(url).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'search',
    summary: 'search the web: /search <query>',
    run: (host, args) => {
      const query = args.trim()
      if (query === '') throw new Error('usage: /search <query>')
      host.searchWeb(query).then((lines) => { host.notice(lines.join('\n')) })
        .catch((error: unknown) => { host.notice(error instanceof Error ? error.message : String(error), 'error') })
    },
  },
  {
    name: 'plugins',
    summary: 'list the plugins loaded in this process (install or remove with `dsh plugin`)',
    run: (host) => {
      const lines = host.listPlugins()
      host.notice(lines.length === 0 ? 'No plugin list is available.' : lines.join('\n'))
    },
  },
  { name: 'fork', summary: 'branch into a new Session at the latest finished turn', run: (host) => { host.fork() } },
  { name: 'rewind', summary: 'go back before an earlier prompt in a new Session', run: (host) => { host.rewind() } },
  { name: 'resume', summary: 'switch to an earlier Session of this directory', run: (host) => { host.pickSession() } },
  { name: 'new', summary: 'start a new Session', run: (host) => { host.newSession() } },
  { name: 'interrupt', summary: 'stop the running turn', run: host => host.interrupt() },
  {
    name: 'permissions',
    summary: 'show or set the permission preset: /permissions [name]',
    run: (host, args) => {
      const name = args.trim()
      if (name === '') host.notice(`presets: ${host.permissionModes().join(', ')}`)
      else host.setPermissionMode(name)
    },
  },
  {
    name: 'approvals',
    summary: 'set approval behavior: /approvals ask|never',
    run: (host, args) => { host.setApprovalPolicy(args.trim()) },
  },
  { name: 'exit', summary: 'quit', run: host => host.exit() },
]

/**
 * Run a built-in slash command line.
 * @param host - application actions.
 * @param line - input beginning with `/`.
 * @returns false when no built-in command has that name, so the caller can try plugin commands.
 */
export function runSlash(host: CommandHost, line: string): boolean {
  const [head = '', ...rest] = line.slice(1).split(/\s+/)
  const command = COMMANDS.find(candidate => candidate.name === head || (head === 'quit' && candidate.name === 'exit'))
  if (command === undefined) return false
  try {
    command.run(host, rest.join(' '))
  } catch (error: unknown) {
    host.notice(error instanceof Error ? error.message : String(error), 'error')
  }
  return true
}
