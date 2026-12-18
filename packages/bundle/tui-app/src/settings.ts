/**
 * `/settings` and `/mcp`: read and edit plugin configuration through the Settings service, and list and restart MCP servers.
 * The functions take narrow service views so they run without a composed application.
 * @module @deepseek-ai/dsh-tui/settings
 */

/** One plugin entry's live configuration as the Settings service describes it. */
export interface SettingsEntry {
  readonly ns: string
  readonly revision: number
  readonly value: unknown
  readonly secrets?: readonly { readonly path: readonly string[]; readonly set: boolean }[]
}

/** The part of the Settings service these commands use. */
export interface SettingsPort {
  describe(options: { redactSecrets: true }): readonly SettingsEntry[]
  mutate(ns: string, ops: readonly ({ op: 'set'; path: readonly string[]; value: unknown } | { op: 'unset'; path: readonly string[] })[], expectedRevision?: number): Promise<void>
}

/** Usage line for `/settings`. */
export const SETTINGS_USAGE = 'usage: /settings | /settings <entry> | /settings set <entry> <path> <value> | /settings unset <entry> <path>'

/**
 * Parse a command value: JSON when it parses, otherwise the raw text as a string.
 * @param text - the words after the path.
 * @returns the value to store.
 */
export function parseValue(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed
  } catch (error) {
    // Not JSON: the words are a plain string value such as a model name.
    if (error instanceof SyntaxError) return text
    throw error
  }
}

/**
 * Walk a dotted path through a value.
 * @param value - root value.
 * @param path - field names from the root.
 * @returns the value at the path, or undefined.
 */
function at(value: unknown, path: readonly string[]): unknown {
  let node = value
  for (const key of path) {
    if (typeof node !== 'object' || node === null) return undefined
    node = (node as Record<string, unknown>)[key]
  }
  return node
}

function isSecretPath(entry: SettingsEntry, path: readonly string[]): boolean {
  return (entry.secrets ?? []).some(secret => secret.path.join('.') === path.join('.'))
}

/**
 * Run one `/settings` line.
 * @param port - the Settings service.
 * @param line - the words after `/settings`.
 * @returns the lines to show.
 * @throws Error with the usage text for a malformed line, or when the entry or field is unknown or secret.
 */
export async function runSettings(port: SettingsPort, line: string): Promise<string[]> {
  const words = line.trim().split(/\s+/).filter(word => word !== '')
  const entries = port.describe({ redactSecrets: true })
  const find = (ns: string | undefined): SettingsEntry => {
    const entry = entries.find(row => row.ns === ns)
    if (entry === undefined) throw new Error(`No configurable entry "${ns ?? ''}". Run /settings to list them.`)
    return entry
  }
  const [verb, ns, path, ...rest] = words
  if (verb === undefined) return [`${entries.length} configurable entries (open one with /settings <entry>):`, ...entries.map(entry => entry.ns).sort()]
  if (verb !== 'set' && verb !== 'unset') {
    return JSON.stringify(find(verb).value, undefined, 2).split('\n')
  }
  if (ns === undefined || path === undefined || (verb === 'set' && rest.length === 0)) throw new Error(SETTINGS_USAGE)
  const entry = find(ns)
  const fields = path.split('.')
  if (isSecretPath(entry, fields)) throw new Error(`${path} is a secret; use /login for the API key or edit the profile file for other secrets`)
  if (verb === 'unset') {
    await port.mutate(ns, [{ op: 'unset', path: fields }], entry.revision)
    return [`Reset ${ns}.${path} to its default.`]
  }
  const value = parseValue(rest.join(' '))
  await port.mutate(ns, [{ op: 'set', path: fields, value }], entry.revision)
  return [`Set ${ns}.${path} = ${JSON.stringify(value)}`, `Now: ${JSON.stringify(at(port.describe({ redactSecrets: true }).find(row => row.ns === ns)?.value, fields))}`]
}

/** One MCP server row as the manager lists it. */
export interface McpRow {
  readonly name: string
  readonly configured: boolean
  readonly status: { readonly state: string } & Readonly<Record<string, unknown>>
  /** Latest explicit sign-in attempt of an OAuth server. */
  readonly authorization?: { readonly phase: string; readonly authorizationUrl?: string; readonly lastError?: string }
}

/** The part of the MCP manager these commands use. */
export interface McpPort {
  list(): readonly McpRow[]
  restart(name: string): Promise<void>
  signOut(name: string): Promise<void>
  /** Start an OAuth sign-in; the attempt is then visible through `list()`. */
  startAuthorization(name: string): Promise<unknown>
}

/**
 * Render the MCP server list.
 * @param rows - rows from the manager.
 * @returns the lines to show.
 */
export function formatMcp(rows: readonly McpRow[]): string[] {
  if (rows.length === 0) return ['No MCP servers. Add one with /mcp add <name> <command> [args…] or /mcp add <name> <https-url>.']
  return rows.flatMap((row) => {
    const head = `${row.name.padEnd(24)}${row.status.state}${row.configured ? '' : '  (removed)'}`
    const auth = row.authorization
    if (auth === undefined) return [head]
    const lines = [`${head}  sign-in: ${auth.phase}`]
    if (auth.authorizationUrl !== undefined && auth.phase === 'waiting-browser') lines.push(`  open in a browser: ${auth.authorizationUrl}`)
    if (auth.lastError !== undefined) lines.push(`  ${auth.lastError}`)
    return lines
  })
}

/** Usage line for `/mcp`. */
export const MCP_USAGE = 'usage: /mcp | /mcp add <name> <command> [args…] | /mcp add <name> <https-url> | /mcp rm <name> | /mcp restart <name> | /mcp signout <name>'

/**
 * Build the configuration object of a new MCP server from `add` words.
 * @param words - the command and its arguments, or a single https URL.
 * @returns the server entry for the manager's `servers` dictionary.
 * @throws Error with the usage text when nothing was given.
 */
export function mcpEntry(words: readonly string[]): Record<string, unknown> {
  const [first, ...args] = words
  if (first === undefined) throw new Error(MCP_USAGE)
  if (/^https?:\/\//.test(first) && args.length === 0) return { transport: 'streamable-http', url: first }
  return { transport: 'stdio', command: first, args }
}

/** How long `/mcp auth` waits for the sign-in page address before reporting the state it has. */
const AUTH_URL_WAIT_MS = 15_000

/**
 * Start an OAuth sign-in and report the page to open. The callback is handled by the manager while the TUI runs, so
 * `/mcp` shows the outcome once the browser step finishes.
 * @param manager - the MCP manager.
 * @param name - the server to sign in to.
 * @returns the lines to show.
 */
async function authorize(manager: McpPort, name: string): Promise<string[]> {
  await manager.startAuthorization(name)
  const deadline = Date.now() + AUTH_URL_WAIT_MS
  for (;;) {
    const row = manager.list().find(entry => entry.name === name)
    const auth = row?.authorization
    if (auth?.phase === 'waiting-browser' && auth.authorizationUrl !== undefined) {
      return [`Open this page in a browser to sign in to ${name}:`, auth.authorizationUrl, 'Run /mcp to see when it finishes.']
    }
    if (auth !== undefined && (auth.phase === 'failed' || auth.phase === 'authorized' || auth.phase === 'cancelled')) {
      return [`Sign-in to ${name}: ${auth.phase}${auth.lastError === undefined ? '' : ` (${auth.lastError})`}`]
    }
    if (Date.now() > deadline) return [`Sign-in to ${name} is ${auth?.phase ?? 'not started'}. Run /mcp to follow it.`]
    await new Promise<void>((resolve) => { setTimeout(resolve, 200) })
  }
}

/**
 * Run one `/mcp` line.
 * @param manager - the MCP manager.
 * @param settings - the Settings service, used to add and remove configured servers.
 * @param line - the words after `/mcp`.
 * @returns the lines to show.
 * @throws Error with the usage text for a malformed line.
 */
export async function runMcp(manager: McpPort, settings: SettingsPort | undefined, line: string): Promise<string[]> {
  const [verb, name, ...rest] = line.trim().split(/\s+/).filter(word => word !== '')
  if (verb === undefined || verb === 'list') return formatMcp(manager.list())
  if (name === undefined) throw new Error(MCP_USAGE)
  if (verb === 'restart') { await manager.restart(name); return [`Restarted ${name}.`] }
  if (verb === 'signout') { await manager.signOut(name); return [`Signed out of ${name}.`] }
  if (verb === 'auth') return authorize(manager, name)
  if (verb !== 'add' && verb !== 'rm') throw new Error(MCP_USAGE)
  if (settings === undefined) throw new Error('settings are not composed in this profile')
  const entry = settings.describe({ redactSecrets: true }).find(row => row.ns === 'mcp-manager')
  if (entry === undefined) throw new Error('the MCP manager is not configurable in this profile')
  if (verb === 'rm') {
    await settings.mutate('mcp-manager', [{ op: 'unset', path: ['servers', name] }], entry.revision)
    return [`Removed ${name}.`]
  }
  await settings.mutate('mcp-manager', [{ op: 'set', path: ['servers', name], value: mcpEntry(rest) }], entry.revision)
  return [`Added ${name}. Use /mcp to see its status.`]
}
