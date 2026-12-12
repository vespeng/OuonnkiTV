/**
 * 归一化标题与关键词：统一大小写、全半角，去掉空白与标点符号，
 * 避免「斗罗大陆 2」与「斗罗大陆2」这类写法差异造成漏匹配。
 */
export function normalizeTitle(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]/gu, '')
}

/**
 * 判断标题是否与搜索关键词相关。
 * 仅做归一化后的包含判断，不做分词与拼音转换：源端写法差异由聚合层的回退逻辑兜底。
 */
export function isTitleRelevant(title: string, keyword: string): boolean {
  const normalizedKeyword = normalizeTitle(keyword)
  if (!normalizedKeyword) return true
  return normalizeTitle(title).includes(normalizedKeyword)
}
