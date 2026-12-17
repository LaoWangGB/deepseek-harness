/**
 * Text renderings of the web fetch and web search services for `/web` and `/search`.
 * @module @deepseek-ai/dsh-tui/web
 */

/** Longest page text shown, in lines. */
const PAGE_LINES = 150

/** A fetched page as the web service returns it. */
export interface FetchedPage {
  readonly url: string
  readonly statusCode: number
  readonly body: { readonly kind: string; readonly content: string }
  readonly truncated: boolean
}

/**
 * Render a fetched page.
 * @param page - fetch result.
 * @returns header and the first lines of the page text.
 */
export function formatPage(page: FetchedPage): string[] {
  const text = page.body.kind === 'html'
    ? page.body.content.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n')
    : page.body.content
  const lines = text.trim().split('\n')
  const shown = lines.slice(0, PAGE_LINES)
  const notes = [
    ...lines.length > shown.length ? [`… ${lines.length - shown.length} more line(s) not shown`] : [],
    ...page.truncated ? ['… the page was truncated by the fetch provider'] : [],
  ]
  return [`${page.url}  (HTTP ${page.statusCode})`, ...shown, ...notes]
}

/** One search result as the web service returns it. */
export interface FoundSource {
  readonly url: string
  readonly title?: string
  readonly snippet?: string
}

/**
 * Render search results, numbered.
 * @param content - provider answer text, when any.
 * @param sources - cited sources.
 * @returns the lines to show.
 */
export function formatSearch(content: string | undefined, sources: readonly FoundSource[]): string[] {
  const head = content === undefined || content.trim() === '' ? [] : [content.trim(), '']
  if (sources.length === 0) return [...head, 'No results.']
  return [...head, ...sources.flatMap((source, i) => [
    `${i + 1}. ${source.title ?? source.url}`,
    `   ${source.url}`,
    ...source.snippet === undefined ? [] : [`   ${source.snippet}`],
  ])]
}
