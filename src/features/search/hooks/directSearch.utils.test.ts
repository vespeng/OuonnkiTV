import { describe, expect, it } from 'vitest'
import type { VideoItem, VideoSource } from '@ouonnki/cms-core'
import { getSourcesToFetch, sortBySourceHitRate } from './directSearch.utils'

function createSource(id: string): VideoSource {
  return {
    id,
    name: id,
    url: `https://example.com/${id}`,
    detailUrl: `https://example.com/${id}`,
    isEnabled: true,
    updatedAt: new Date(),
    timeout: 5000,
    retry: 1,
  }
}

describe('getSourcesToFetch', () => {
  it('无缓存时返回全部启用源', () => {
    const selectedAPIs = [createSource('a'), createSource('b')]
    const result = getSourcesToFetch(selectedAPIs, new Map(), 2)

    expect(result.map(item => item.id)).toEqual(['a', 'b'])
  })

  it('页码超出缓存总页数时跳过该源', () => {
    const selectedAPIs = [createSource('a'), createSource('b'), createSource('c')]
    const cache = new Map([
      ['a', { totalPages: 1, totalResults: 10 }],
      ['b', { totalPages: 3, totalResults: 20 }],
    ])

    const result = getSourcesToFetch(selectedAPIs, cache, 2)

    expect(result.map(item => item.id)).toEqual(['b', 'c'])
    expect(result).toHaveLength(2)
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
