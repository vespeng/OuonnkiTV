import { useEffect, useState, useRef, useCallback } from 'react'
import { Search, X, ArrowLeft, History } from 'lucide-react'
import { motion } from 'framer-motion'

import { Input } from '@/shared/components/ui/input'
import { Button } from '@/shared/components/ui/button'
import { Popover, PopoverContent, PopoverAnchor } from '@/shared/components/ui/popover'
import { useSearch, useSearchHistory, useSearchSuggestions } from '@/shared/hooks'
import { ScrollArea } from '@/shared/components/ui/scroll-area'
import { SearchHistoryDeleteButton } from './common/SearchHistoryDeleteButton'
import { SearchSuggestions } from './common/SearchSuggestions'

// 创建支持 motion 的 Button 组件
const MotionButton = motion.create(Button)

interface SearchBoxProps {
  /** 移动端搜索框展开状态变化回调，用于父组件调整布局 */
  onMobileSearchChange?: (isOpen: boolean) => void
}

export default function SearchBox({ onMobileSearchChange }: SearchBoxProps) {
  const { search: searchQuery, searchMovie } = useSearch()
  const { searchHistory, removeSearchHistoryItem } = useSearchHistory()
  const { suggestions, isLoading, fetchSuggestions, clearSuggestions } =
    useSearchSuggestions(searchHistory)

  const [inputContent, setInputContent] = useState('')
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false)
  const [isDropdownOpen, setIsDropdownOpen] = useState(false)

  const mobileInputRef = useRef<HTMLInputElement>(null)
  const desktopInputRef = useRef<HTMLInputElement>(null)
  const blurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (isMobileSearchOpen) mobileInputRef.current?.focus()
  }, [isMobileSearchOpen])

  // 判断是否应该显示下拉框
  const hasContent = inputContent.trim().length > 0
  const hasHistory = searchHistory.length > 0
  const hasSuggestions = suggestions.length > 0
  const shouldShowDropdown =
    isDropdownOpen && (hasContent ? hasSuggestions || isLoading : hasHistory)

  const handleInteractiveItemKeyDown = (
    event: React.KeyboardEvent<HTMLDivElement>,
    action: () => void,
  ) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    action()
  }

  const handleSearch = useCallback(
    (content: string) => {
      clearSuggestions()
      setInputContent(content)
      searchMovie(content)
      setIsDropdownOpen(false)
      if (isMobileSearchOpen) {
        setIsMobileSearchOpen(false)
        onMobileSearchChange?.(false)
      }
    },
    [clearSuggestions, isMobileSearchOpen, onMobileSearchChange, searchMovie],
  )

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') handleSearch(inputContent)
    if (event.key === 'Escape') {
      clearSuggestions()
      setIsDropdownOpen(false)
    }
  }

  const handleClear = () => {
    setInputContent('')
    clearSuggestions()
  }

  const handleInputChange = (value: string) => {
    setInputContent(value)
    setIsDropdownOpen(true)
    if (value.trim()) {
      fetchSuggestions(value)
    } else {
      clearSuggestions()
    }
  }

  const handleFocus = () => {
    // 清除之前的 blur 超时
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current)
    }
    setIsDropdownOpen(true)
  }

  const handleBlur = () => {
    // 延迟关闭以允许点击下拉项
    blurTimeoutRef.current = setTimeout(() => {
      clearSuggestions()
      setIsDropdownOpen(false)
    }, 200)
  }

  const openMobileSearch = () => {
    setIsMobileSearchOpen(true)
    onMobileSearchChange?.(true)
  }

  const closeMobileSearch = () => {
    clearSuggestions()
    setIsMobileSearchOpen(false)
    setIsDropdownOpen(false)
    onMobileSearchChange?.(false)
  }

  useEffect(() => {
    setInputContent(searchQuery)
    clearSuggestions()
  }, [searchQuery, clearSuggestions])

  // 清理定时器
  useEffect(() => {
    return () => {
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current)
      }
    }
  }, [])

  // 下拉框内容组件
  const DropdownContent = () => (
    <div className="p-1">
      <ScrollArea className="max-h-100 px-3">
        {!hasContent ? (
          // 最近搜索
          <div>
            <div className="text-muted-foreground px-3 py-2 text-xs font-medium">最近搜索</div>
            {searchHistory.map(item => (
              <div
                key={item.id}
                className="hover:bg-accent group flex cursor-pointer items-center rounded-lg px-3 py-2 transition-colors"
                onClick={() => handleSearch(item.content)}
                role="button"
                tabIndex={0}
                onKeyDown={e => handleInteractiveItemKeyDown(e, () => handleSearch(item.content))}
              >
                <History className="text-muted-foreground mr-3 size-4 shrink-0" />
                <span className="flex-1 truncate">{item.content}</span>
                <SearchHistoryDeleteButton content={item.content} onDelete={() => removeSearchHistoryItem(item.id)} />
              </div>
            ))}
          </div>
        ) : (
          <SearchSuggestions items={suggestions} loading={isLoading} onSelect={handleSearch} />
        )}
      </ScrollArea>
    </div>
  )

  return (
    <>
      {/* 移动端搜索模式下的返回按钮 */}
      <div
        inert={!isMobileSearchOpen}
        aria-hidden={!isMobileSearchOpen}
        className={`absolute left-2 transition-all duration-300 ease-out sm:hidden ${
          isMobileSearchOpen
            ? 'translate-x-0 opacity-100'
            : 'pointer-events-none -translate-x-4 opacity-0'
        }`}
      >
        <Button size="icon" variant="ghost" aria-label="关闭搜索" className="size-9" onClick={closeMobileSearch}>
          <ArrowLeft className="text-primary" size={20} />
        </Button>
      </div>

      {/* 搜索框容器 */}
      <div className="flex flex-auto items-center">
        {/* 桌面端搜索框 */}
        <Popover open={shouldShowDropdown && !isMobileSearchOpen}>
          <PopoverAnchor asChild>
            <div className="relative hidden w-full items-center rounded-full border border-input bg-background shadow-xs focus-within:ring-2 focus-within:ring-ring/50 sm:flex">
              <Input
                ref={desktopInputRef}
                placeholder="搜索"
                className="h-9 flex-1 border-0 bg-transparent px-3 text-base shadow-none focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent"
                value={inputContent}
                onChange={e => handleInputChange(e.target.value)}
                onKeyDown={handleKeyDown}
                onFocus={handleFocus}
                onBlur={handleBlur}
              />
              {inputContent.length > 0 && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="text-muted-foreground hover:text-foreground shrink-0 px-2 transition-colors"
                >
                  <X size={16} />
                </button>
              )}
              <Button
                variant="ghost"
                disabled={inputContent.length === 0}
                className="h-9 w-16 shrink-0 rounded-full hover:bg-accent"
                onClick={() => handleSearch(inputContent)}
              >
                <Search className="text-primary" size={20} />
              </Button>
            </div>
          </PopoverAnchor>
          <PopoverContent
            className="w-[var(--radix-popover-trigger-width)] p-0"
            align="start"
            sideOffset={8}
            onOpenAutoFocus={e => e.preventDefault()}
          >
            <DropdownContent />
          </PopoverContent>
        </Popover>

        {/* 移动端展开的搜索框 */}
        <Popover open={shouldShowDropdown && isMobileSearchOpen}>
          <PopoverAnchor asChild>
            <div
              inert={!isMobileSearchOpen}
              aria-hidden={!isMobileSearchOpen}
              className={`absolute right-4 left-12 transition-all duration-300 ease-out sm:hidden ${
                isMobileSearchOpen
                  ? 'scale-100 opacity-100'
                  : 'pointer-events-none scale-95 opacity-0'
              }`}
            >
              <div className="relative flex w-full items-center rounded-full border border-input bg-background shadow-xs focus-within:ring-2 focus-within:ring-ring/50">
                <Input
                  ref={mobileInputRef}
                  placeholder="搜索"
                  className="h-9 flex-1 border-0 bg-transparent px-3 text-base shadow-none focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent"
                  value={inputContent}
                  onChange={e => handleInputChange(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onFocus={handleFocus}
                  onBlur={handleBlur}
                />
                {inputContent.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClear}
                    className="text-muted-foreground hover:text-foreground shrink-0 px-2 transition-colors"
                  >
                    <X size={16} />
                  </button>
                )}
                <MotionButton
                  variant="ghost"
                  disabled={inputContent.length === 0}
                  className="h-9 w-12 shrink-0 rounded-full hover:bg-accent"
                  onClick={() => handleSearch(inputContent)}
                  layout
                >
                  {isMobileSearchOpen && (
                    <motion.span layoutId="mobile-search-icon">
                      <Search className="text-primary" size={18} />
                    </motion.span>
                  )}
                </MotionButton>
              </div>
            </div>
          </PopoverAnchor>
          <PopoverContent
            className="w-[calc(100vw-64px)] p-0"
            align="start"
            sideOffset={8}
            onOpenAutoFocus={e => e.preventDefault()}
          >
            <DropdownContent />
          </PopoverContent>
        </Popover>
      </div>

      {/* 移动端搜索触发按钮 */}
      <Button
        aria-label="打开搜索"
        inert={isMobileSearchOpen}
        aria-hidden={isMobileSearchOpen}
        size="icon"
        variant="ghost"
        className={`size-7 sm:hidden ${isMobileSearchOpen ? 'invisible' : ''}`}
        onClick={openMobileSearch}
      >
        {!isMobileSearchOpen && (
          <motion.span layoutId="mobile-search-icon">
            <Search className="text-primary" size={20} />
          </motion.span>
        )}
      </Button>

      {/* 用于传递移动端搜索状态给父组件的隐藏元素 */}
      <input type="hidden" data-mobile-search-open={isMobileSearchOpen} />
    </>
  )
}

export { SearchBox }
export type { SearchBoxProps }
