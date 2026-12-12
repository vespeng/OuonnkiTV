import type { VideoItem, VideoSource } from '@ouonnki/cms-core'

export interface SourcePaginationInfo {
  totalPages: number
  totalResults: number
}

export function getSourcesToFetch(
  selectedAPIs: VideoSource[],
  cachedSources: Map<string, SourcePaginationInfo>,
  page: number,
): VideoSource[] {
  return selectedAPIs.filter(source => {
    const cached = cachedSources.get(source.id)
    if (!cached) return true
    return page <= cached.totalPages
  })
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
