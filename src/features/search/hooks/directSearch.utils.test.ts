import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CmsClient, SearchResult, VideoItem, VideoSource } from '@ouonnki/cms-core'
import {
  sortBySourceHitRate,
  startDirectSearch,
  type DirectSearchSnapshot,
} from './directSearch.utils'

const sources: VideoSource[] = ['a', 'b', 'c', 'd'].map(id => ({
  id,
  name: id,
  url: `https://${id}.example`,
  isEnabled: true,
}))

function hit(id: string, totalPages = 1): SearchResult {
  return {
    success: true,
    items: [{ vod_id: id, vod_name: id }],
    pagination: { page: 1, totalPages, totalResults: totalPages },
  }
}

const empty: SearchResult = { success: true, items: [] }
const failure: SearchResult = { success: false, items: [], error: '失败' }
const timeout: SearchResult = { ...failure, timedOut: true }

const search = vi.fn<CmsClient['search']>()
let current: DirectSearchSnapshot
function begin(query = '片名', count = 4, concurrency = 3) {
  return startDirectSearch(
    { client: { search }, query, sources: sources.slice(0, count), concurrency },
    snapshot => {
      current = snapshot
    },
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  search.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('直连搜索', () => {
  it('统计四类结果，仅重试异常源，同一请求未完成时不重复重试', async () => {
    search
      .mockResolvedValueOnce(hit('a'))
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(failure)
      .mockResolvedValueOnce(timeout)
      .mockResolvedValueOnce(hit('d'))
    begin()
    await vi.advanceTimersByTimeAsync(0)
    expect(search).toHaveBeenCalledTimes(4)
    expect(current.progress.map(entry => entry.status)).toEqual([
      'hit',
      'empty',
      'failed',
      'timeout',
    ])
    for (const id of ['a', 'b', 'd', 'd']) current.retrySource(id)
    expect(current.results.map(item => item.vod_id)).toEqual(['a'])
    expect(current.progress[3].status).toBe('pending')
    await vi.advanceTimersByTimeAsync(0)
    expect(search).toHaveBeenCalledTimes(5)
    expect(search.mock.calls[4].slice(0, 3)).toEqual(['片名', sources[3], 1])
    expect(current.progress.map(entry => entry.status)).toEqual(['hit', 'empty', 'failed', 'hit'])
    expect(current.results.map(item => item.vod_id)).toEqual(['a', 'd'])
  })

  it('首批请求全部启用源，滚动跳过已到底的源，按各源页码重试并去重', async () => {
    search
      .mockResolvedValueOnce(hit('a'))
      .mockResolvedValueOnce(hit('b1', 3))
      .mockResolvedValueOnce(hit('c1', 4))
      .mockResolvedValueOnce(failure)
      .mockResolvedValueOnce(hit('c2', 4))
      .mockResolvedValueOnce(hit('c2', 4))
      .mockResolvedValueOnce(hit('b2', 3))
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(hit('c4', 4))
    begin('片名', 3)
    await vi.advanceTimersByTimeAsync(0)
    current.loadMore()
    await vi.advanceTimersByTimeAsync(0)
    current.loadMore()
    await vi.advanceTimersByTimeAsync(0)
    current.retrySource('b')
    await vi.advanceTimersByTimeAsync(0)
    current.loadMore()
    await vi.advanceTimersByTimeAsync(0)
    expect(search.mock.calls.map(([, source, page]) => source.id + page)).toEqual([
      'a1',
      'b1',
      'c1',
      'b2',
      'c2',
      'c3',
      'b2',
      'b3',
      'c4',
    ])
    expect(current.progress.every(entry => !entry.hasMore && entry.status === 'hit')).toBe(true)
    expect(current.results.map(item => item.vod_id)).toEqual(['a', 'b1', 'c1', 'c2', 'b2', 'c4'])
  })

  it('慢源不阻塞增量结果，切换关键词后忽略旧响应并取消排队请求', async () => {
    let finish!: (value: SearchResult) => void
    const pending = new Promise<SearchResult>(resolve => {
      finish = resolve
    })
    search.mockResolvedValueOnce(hit('快')).mockReturnValueOnce(pending)
    const stop = begin('旧', 3, 1)
    await vi.advanceTimersByTimeAsync(0)
    expect(current.results[0].vod_name).toBe('快')
    expect(search).toHaveBeenCalledTimes(2)
    stop()
    expect(search.mock.calls[1][3]?.aborted).toBe(true)
    search.mockResolvedValueOnce(hit('新'))
    begin('新', 1)
    await vi.advanceTimersByTimeAsync(0)
    const latest = current
    finish(hit('旧'))
    await vi.advanceTimersByTimeAsync(0)
    expect(current).toBe(latest)
    expect(current.results[0].vod_name).toBe('新')
    expect(search).toHaveBeenCalledTimes(3)
  })
})

function createItem(id: string, sourceCode: string): VideoItem {
  return { vod_id: id, vod_name: id, source_code: sourceCode }
}

describe('sortBySourceHitRate', () => {
  it('命中率高的源结果排在前面', () => {
    const items = [createItem('1', 'low'), createItem('2', 'high'), createItem('3', 'high')]
    const hitRates = new Map([
      ['low', 0.2],
      ['high', 1],
    ])

    const result = sortBySourceHitRate(items, hitRates)

    expect(result.map(item => item.vod_id)).toEqual(['2', '3', '1'])
  })

  it('命中率相同时保持原始顺序', () => {
    const items = [createItem('1', 'a'), createItem('2', 'b'), createItem('3', 'a')]
    const hitRates = new Map([
      ['a', 0.5],
      ['b', 0.5],
    ])

    const result = sortBySourceHitRate(items, hitRates)

    expect(result.map(item => item.vod_id)).toEqual(['1', '2', '3'])
  })

  it('未记录命中率的源视为最低优先级', () => {
    const items = [createItem('1', 'unknown'), createItem('2', 'known')]
    const hitRates = new Map([['known', 0.1]])

    const result = sortBySourceHitRate(items, hitRates)

    expect(result.map(item => item.vod_id)).toEqual(['2', '1'])
  })
})
