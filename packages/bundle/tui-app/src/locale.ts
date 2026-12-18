/**
 * Interface languages of the terminal app: fixed chrome text and command summaries.
 * Model output, tool output, and error messages from other plugins are never translated.
 * @module @deepseek-ai/dsh-tui/locale
 */

/** Supported interface languages. */
export type Locale = 'en' | 'zh'

/** Language names accepted by `--lang`. */
export const LOCALES: readonly Locale[] = ['en', 'zh']

/**
 * Choose the interface language.
 * @param flag - value of `--lang`, when given.
 * @param env - process environment; `DSH_LANG`, `LC_ALL`, `LC_MESSAGES`, then `LANG` are read in that order.
 * @returns `zh` when the first set variable starts with `zh`, else `en`.
 */
export function resolveLocale(flag: string | undefined, env: Readonly<Record<string, string | undefined>>): Locale {
  if (flag === 'en' || flag === 'zh') return flag
  const value = [env.DSH_LANG, env.LC_ALL, env.LC_MESSAGES, env.LANG].find(word => word !== undefined && word !== '')
  return value?.toLowerCase().startsWith('zh') === true ? 'zh' : 'en'
}

/** Fixed chrome text of the interface. */
export interface UiText {
  readonly running: string
  readonly working: string
  readonly ready: string
  readonly imagesStaged: (count: number) => string
  readonly allow: (tool: string) => string
  readonly allowKeys: string
  readonly secretKeys: string
  readonly pickerKeys: string
  readonly questionKeys: string
  readonly questionKeysMulti: string
  readonly other: string
  readonly noResult: string
}

const EN: UiText = {
  running: '  running…',
  working: '⠿ working (Esc to interrupt)',
  ready: 'ready',
  imagesStaged: count => `${count} image(s) staged`,
  allow: tool => `Allow ${tool}?`,
  allowKeys: '[y] allow once   [n] reject',
  secretKeys: 'Enter save   Esc cancel   (input is hidden and never logged)',
  pickerKeys: '↑/↓ move   Enter select   Esc cancel',
  questionKeys: '↑/↓ move   Enter select   Esc skip',
  questionKeysMulti: '↑/↓ move   Space toggle   Enter confirm   Esc skip',
  other: 'Other… (type your own answer)',
  noResult: '(no result)',
}

const ZH: UiText = {
  running: '  运行中…',
  working: '⠿ 处理中（Esc 中断）',
  ready: '就绪',
  imagesStaged: count => `已暂存 ${count} 张图片`,
  allow: tool => `允许 ${tool} 吗？`,
  allowKeys: '[y] 允许一次   [n] 拒绝',
  secretKeys: 'Enter 保存   Esc 取消   （输入内容已隐藏，不会写入日志）',
  pickerKeys: '↑/↓ 移动   Enter 选择   Esc 取消',
  questionKeys: '↑/↓ 移动   Enter 选择   Esc 跳过',
  questionKeysMulti: '↑/↓ 移动   空格 勾选   Enter 确认   Esc 跳过',
  other: '其他…（输入你自己的答案）',
  noResult: '（无结果）',
}

/**
 * Chrome text for a language.
 * @param locale - interface language.
 * @returns the fixed strings.
 */
export function uiText(locale: Locale): UiText {
  return locale === 'zh' ? ZH : EN
}

const SUMMARY_ZH: Readonly<Record<string, string>> = {
  help: '列出命令',
  clear: '清屏（会话日志保留）',
  session: '显示用于 --resume 的会话 id',
  model: '选择模型：/model [id]',
  effort: '选择推理强度：/effort [id]',
  jobs: '后台任务：/jobs [kill <id>]',
  agents: '列出子 agent',
  rename: '设置会话标题：/rename <标题>',
  export: '保存对话为 Markdown，或原始日志为 JSON 行：/export [文件] | /export log [文件]',
  login: '保存 DeepSeek API 密钥（隐藏输入）；/login status 查看状态',
  logout: '删除已保存的 DeepSeek API 密钥',
  schedule: '定时提示词：/schedule [add in|every|daily|weekly|cron …] [pause|resume|run|rm <id>]',
  fork: '在最近一轮结束处分叉为新会话',
  rewind: '回到较早的提示词之前，在新会话中继续',
  resume: '切换到本目录较早的会话',
  new: '开始新会话',
  interrupt: '停止正在运行的这一轮',
  permissions: '显示或设置权限预设：/permissions [名称]',
  approvals: '设置审批行为：/approvals ask|never',
  exit: '退出',
  image: '为下一条提示词附加图片：/image <路径> | /image clear',
  status: '显示模型、推理强度、权限、审批策略、目录和密钥来源',
  diff: '最近一轮改动的文件：/diff [文件序号]',
  files: '列出目录：/files [路径]',
  open: '预览文本文件：/open <路径> [起始行]',
  stats: '本会话的轮次、步骤和耗时合计',
  outline: '每一轮的首个提示词和最终回答',
  trajectory: '带耗时的事件账本：/trajectory [轮次]',
  team: 'Agent Team 任务板：/team [on|off]',
  settings: '查看或修改插件设置：/settings [条目] | set <条目> <路径> <值> | unset <条目> <路径>',
  skills: '列出技能，或查看某个技能：/skills [名称]',
  deliverables: '模型在本会话中提交的文件',
  ref: '在提示中引用另一个会话：/ref [搜索词]',
  mcp: 'MCP 服务器：/mcp [add <名称> <命令…|url> | rm|restart|signout|auth <名称>]',
  plugin: '用 pnpm 参数安装或移除插件：/plugin add <包> | remove <包> | ls（重启后生效）',
  web: '以文本获取网页：/web <url>',
  search: '搜索网页：/search <查询>',
  shell: '在工作目录打开交互式 shell；exit 返回这里',
  plugins: '列出本进程已加载的插件（用 `dsh plugin` 安装或移除）',
  feedback: '给最近的回答打分：/feedback [up|down [备注] | clear]',
  quote: '把较早的消息引用到输入框：/quote [n]',
}

/**
 * Localize one command summary.
 * @param locale - interface language.
 * @param name - command name without the slash.
 * @param english - the English summary, returned for English and for commands without a translation.
 * @returns the summary to show.
 */
export function summaryOf(locale: Locale, name: string, english: string): string {
  return locale === 'zh' ? SUMMARY_ZH[name] ?? english : english
}
