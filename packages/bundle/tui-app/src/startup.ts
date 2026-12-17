/**
 * The terminal app's command-line provider: it parses the optional first
 * prompt, Session resume, permission options, and help, then publishes
 * {@link TUI_STARTUP_SERVICE}. The runner is an ordinary consumer whose lazy
 * config waits for that service.
 * @module @deepseek-ai/dsh-tui/startup
 */

import { Command, Option } from 'commander'
import type { Context } from '@deepseek-ai/cordis'
import { parseCmdline } from '@deepseek-ai/dsh-cmdline'
import { LOCALES, resolveLocale, type Locale } from './locale.ts'
import { APPROVAL_POLICIES, type ApprovalPolicy } from '@deepseek-ai/dsh-user-approval'

/** Stable Cordis plugin name. */
export const name = 'tui-startup'

/** Services required before the command line can be resolved. */
export const inject = ['cmdlineArgs']

/** Service provided by this plugin and injected by the terminal runner. */
export const TUI_STARTUP_SERVICE = 'tuiStartup'

/** What the runner row reads from {@link TUI_STARTUP_SERVICE}. */
export interface TuiStartupValues {
  /** First prompt submitted after the interface opens; absent starts with an empty input. */
  prompt: string | undefined
  /** Exact Session identity to resume; `true` opens the Session picker; absent starts a new Session. */
  resume: string | true | undefined
  /** Permission preset applied before the first prompt; absent keeps the Session policy. */
  permissionMode?: string
  /** Approval behavior applied after the preset; absent keeps the current policy. */
  approvalPolicy?: ApprovalPolicy
  /** Interface language from `--lang`, `DSH_LANG`, or the locale variables. */
  locale: Locale
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Parsed arguments of this terminal invocation. */
    tuiStartup: TuiStartupValues
  }
}

/**
 * This app's command: the optional prompt positional, its options, and help.
 * @returns a fresh program, so one process can parse more than once (tests).
 */
function tuiCommand(): Command {
  return new Command()
    .name('dsh --profile tui')
    .description('Interactive terminal chat with the same Agent, tools, and Sessions as the Web app.')
    .helpOption('-h, --help', 'show this help')
    .option('--resume [id]', 'resume the Session with this id; without an id, pick one from a list')
    .option('--permission-mode <preset>', 'select a configured permission preset before the first prompt')
    .addOption(new Option('--approval-policy <policy>', 'set approval behavior after selecting the permission preset')
      .choices([...APPROVAL_POLICIES]))
    .addOption(new Option('--lang <language>', 'interface language; default follows DSH_LANG, LC_ALL, or LANG').choices([...LOCALES]))
    .argument('[prompt...]', 'optional first prompt; multiple words are joined by spaces')
    .addHelpText('after', `
Examples:
  dsh --profile tui                       open a new Session
  dsh --profile tui "explain this repo"   open a new Session and submit a first prompt
  dsh --profile tui --resume              pick a previous Session in this directory
  dsh --profile tui --resume session-…    resume an exact Session
`)
}

/**
 * Parse and provide the terminal invocation as an ordinary Cordis service.
 * On rejection and on `--help` nothing is provided, so no interface opens.
 * @param ctx - plugin context carrying the command line.
 */
export function apply(ctx: Context): void {
  const program = tuiCommand()
  program.action(() => {
    const options = program.opts<{
      resume?: string | true
      permissionMode?: string
      approvalPolicy?: ApprovalPolicy
      lang?: Locale
    }>()
    if (typeof options.resume === 'string' && options.resume.trim() === '') {
      program.error('error: --resume requires a non-empty session id or no value')
    }
    if (options.permissionMode !== undefined && options.permissionMode.trim() === '') {
      program.error('error: --permission-mode requires a non-empty preset name')
    }
    const joined = program.args.join(' ')
    ctx.provide(TUI_STARTUP_SERVICE, {
      prompt: joined.trim() === '' ? undefined : joined,
      resume: options.resume,
      locale: resolveLocale(options.lang, process.env),
      ...options.permissionMode === undefined ? {} : { permissionMode: options.permissionMode.trim() },
      ...options.approvalPolicy === undefined ? {} : { approvalPolicy: options.approvalPolicy },
    } satisfies TuiStartupValues)
  })
  parseCmdline(ctx, program)
}
