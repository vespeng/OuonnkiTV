import type { VideoItem, VideoSource, SearchResult, Pagination } from '../types'
import { createConcurrencyLimiter } from './concurrency'
import { isTitleRelevant } from '../utils/relevance'

/**
 * 单源匹配统计
 */
export interface MatchStats {
  /** 该源原始返回条数 */
  total: number
  /** 标题命中关键词的条数 */
  matched: number
}

/**
 * 聚合搜索选项
 */
export interface AggregatorOptions {
  /** 并发限制数 */
  concurrencyLimit: number
  /** 进度回调 */
  onProgress?: (completed: number, total: number, source: VideoSource) => void
  /** 结果回调（增量） */
  onResult?: (
    items: VideoItem[],
    source: VideoSource,
    pagination?: Pagination,
    matchStats?: MatchStats,
  ) => void
}

/**
 * 聚合搜索函数类型
 */
export type AggregatedSearchFn = (
  query: string,
  sources: VideoSource[],
  page: number,
  signal?: AbortSignal,
) => Promise<VideoItem[]>

/**
 * 创建聚合搜索函数
 * @param searchFn 单源搜索函数
 * @param options 聚合选项
 */
export function createAggregatedSearch(
  searchFn: (query: string, source: VideoSource, page: number) => Promise<SearchResult>,
  options: AggregatorOptions,
): AggregatedSearchFn {
  const { concurrencyLimit, onProgress, onResult } = options

  return async (
    query: string,
    sources: VideoSource[],
    page: number = 1,
    signal?: AbortSignal,
  ): Promise<VideoItem[]> => {
    if (sources.length === 0) {
      console.warn('没有选中任何 API 源')
      return []
    }

    let aborted = false
    if (signal) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }
      signal.addEventListener('abort', () => {
        aborted = true
      })
    }

    const seen = new Set<string>()
    const limiter = createConcurrencyLimiter(concurrencyLimit)
    let completedCount = 0
    // 标题零命中的源先暂存原始结果，等所有源返回后再决定是否整页回退
    const fallbackEntries: {
      source: VideoSource
      items: VideoItem[]
      pagination?: Pagination
    }[] = []
    let matchedCount = 0

    const tasks = sources.map(source =>
      limiter(async () => {
        if (aborted) return [] as VideoItem[]

        let result: SearchResult
        try {
          result = await searchFn(query, source, page)
        } catch (error) {
          if (aborted) return [] as VideoItem[]
          console.warn(`${source.name} 源搜索失败:`, error)
          completedCount++
          onProgress?.(completedCount, sources.length, source)
          return [] as VideoItem[]
        }

        if (aborted) return [] as VideoItem[]

        completedCount++
        onProgress?.(completedCount, sources.length, source)

        if (!result.success) {
          return [] as VideoItem[]
        }

        // 标题不含关键词的结果不展示，避免忽略 wd 参数或全文匹配的源污染列表
        const relevantItems = result.items.filter(item =>
          isTitleRelevant(item.vod_name ?? '', query),
        )
        const matchStats: MatchStats = {
          total: result.items.length,
          matched: relevantItems.length,
        }
        matchedCount += matchStats.matched

        if (matchStats.matched === 0 && matchStats.total > 0) {
          fallbackEntries.push({ source, items: result.items, pagination: result.pagination })
        }

        // 去重
        const newUnique = relevantItems.filter(item => {
          const key = `${item.source_code}_${item.vod_id}`
          if (!seen.has(key)) {
            seen.add(key)
            return true
          }
          return false
        })

        if (aborted) return [] as VideoItem[]

        // 即使结果为空，也要记录分页信息（用于判断是否还有更多页）
        onResult?.(newUnique, source, result.pagination, matchStats)

        if (newUnique.length === 0) return [] as VideoItem[]

        return newUnique
      }),
    )

    // 所有源都没有标题命中时回退原始结果：
    // 采集站标题常带繁体、译名、季数后缀，硬过滤会漏掉有效结果
    const allPromise: Promise<VideoItem[]> = Promise.all(tasks).then(chunks => {
      const merged = chunks.flat()

      if (aborted || matchedCount > 0 || fallbackEntries.length === 0) {
        return merged
      }

      const fallback: VideoItem[] = []
      for (const entry of fallbackEntries) {
        const unique = entry.items.filter(item => {
          const key = `${item.source_code}_${item.vod_id}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        if (unique.length === 0) continue

        onResult?.(unique, entry.source, entry.pagination, { total: entry.items.length, matched: 0 })
        fallback.push(...unique)
      }
      return fallback
    })

    if (signal) {
      const abortPromise = new Promise<VideoItem[]>((_, reject) => {
        signal.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
      return Promise.race([allPromise, abortPromise])
    }

    return allPromise
  }
}
