import {
  createConcurrencyLimiter,
  isTitleRelevant,
  type CmsClient,
  type VideoItem,
  type VideoSource,
} from '@ouonnki/cms-core'

export type SourceStatus = 'pending' | 'hit' | 'empty' | 'failed' | 'timeout'
export interface SourceProgress {
  source: VideoSource
  status: SourceStatus
  page: number
  hasMore: boolean
}

export interface DirectSearchSnapshot {
  results: VideoItem[]
  progress: SourceProgress[]
  loadMore: () => void
  retrySource: (sourceId: string) => void
}

interface DirectSearchRequest {
  client: Pick<CmsClient, 'search'>
  query: string
  sources: VideoSource[]
  concurrency: number
}

export function canRetry(status: SourceStatus) {
  return status === 'failed' || status === 'timeout'
}

/**
 * 每次查询独立管理并发、结果和每个源的页码。一个源失败时仅暂停它自己的翻页，
 * 重试成功后从原页继续，不受其他源已滚动到第几页的影响。
 *
 * 标题相关性过滤沿用 cms-core 聚合层语义：优先展示标题命中关键词的结果；
 * 若所有源都零命中，再回退到原始结果，避免繁体、译名等写法差异导致漏结果。
 */
export function startDirectSearch(
  { client, query, sources, concurrency }: DirectSearchRequest,
  update: (snapshot: DirectSearchSnapshot) => void,
) {
  const controller = new AbortController()
  const { signal } = controller
  const limit = createConcurrencyLimiter(concurrency)
  const progress = new Map<string, SourceProgress>()
  const results = new Map<string, VideoItem>()
  // 标题零命中的源先暂存原始结果，只有全局没有命中时才展示。
  const fallbackResults = new Map<string, VideoItem>()
  const hitRates = new Map<string, number>()

  function publish() {
    const visible = results.size > 0 ? [...results.values()] : [...fallbackResults.values()]
    update({
      results: sortBySourceHitRate(visible, hitRates),
      progress: [...progress.values()],
      loadMore,
      retrySource,
    })
  }

  function requestPage(source: VideoSource, page: number) {
    progress.set(source.id, { source, page, status: 'pending', hasMore: false })
    void limit(async () => {
      if (signal.aborted) return
      const result = await client.search(query, source, page, signal)
      if (signal.aborted) return

      if (!result.success) {
        progress.set(source.id, {
          source,
          page,
          status: result.timedOut ? 'timeout' : 'failed',
          hasMore: false,
        })
      } else {
        const relevantItems = result.items.filter(item =>
          isTitleRelevant(item.vod_name ?? '', query),
        )
        hitRates.set(
          source.id,
          result.items.length > 0 ? relevantItems.length / result.items.length : 0,
        )

        const items = relevantItems.length > 0 ? relevantItems : result.items
        const target = relevantItems.length > 0 ? results : fallbackResults
        for (const item of items) {
          target.set(JSON.stringify([source.id, item.vod_id]), item)
        }

        // 后续空页只表示已到底，前面已返回的命中仍然有效。
        const hasItems = items.length > 0
        progress.set(source.id, {
          source,
          page,
          status: hasItems || page > 1 ? 'hit' : 'empty',
          hasMore: hasItems && page < (result.pagination?.totalPages ?? 0),
        })
      }
      publish()
    })
  }

  function retrySource(id: string) {
    const current = progress.get(id)
    if (signal.aborted || !current || !canRetry(current.status)) return
    requestPage(current.source, current.page)
    publish()
  }

  function loadMore() {
    if (signal.aborted) return
    const current = [...progress.values()]
    if (current.some(entry => entry.status === 'pending')) return
    const more = current.filter(entry => entry.hasMore)
    if (!more.length) return
    for (const { source, page } of more) requestPage(source, page + 1)
    publish()
  }

  if (query) {
    for (const source of sources) requestPage(source, 1)
  }
  publish()
  return () => controller.abort()
}

/**
 * 按源的标题命中率排序：命中率高的源结果排在前面。
 * 命中率相同时保持原始顺序，避免结果在增量返回过程中大幅跳动。
 */
export function sortBySourceHitRate(
  items: VideoItem[],
  hitRates: Map<string, number>,
): VideoItem[] {
  return items
    .map((item, index) => ({
      item,
      index,
      rate: hitRates.get(item.source_code ?? '') ?? 0,
    }))
    .sort((a, b) => b.rate - a.rate || a.index - b.index)
    .map(entry => entry.item)
}
