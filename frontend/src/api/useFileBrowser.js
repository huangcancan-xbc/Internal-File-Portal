import { useState } from 'react'
import { dateRange } from '../utils/dateRange.js'
import { useResource } from './useResource.js'

const emptyFilters = { file_type: '', uploader: '', startTime: '', endTime: '' }

export function useDirectories(scope) {
  const [path, setPath] = useState([])
  const currentDir = path.at(-1)
  const dirs = useResource(`/files/directories?scope=${scope}&parent_id=${currentDir?.id ?? ''}`)
  return { path, currentDir, dirs, setPath }
}

// All file lists retain the same search, filters and sort after version updates.
export function useFileBrowser(scope) {
  const [search, setSearch] = useState('')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const { path, currentDir, dirs, setPath } = useDirectories(scope)
  const [filters, setFilters] = useState(emptyFilters)
  const [sortBy, setSortBy] = useState('created_at')
  const [sortOrder, setSortOrder] = useState('desc')
  const [selected, setSelected] = useState([])

  const range = dateRange(filters)
  const params = new URLSearchParams({ scope, page, per_page: 20, keyword,
    sort_by: sortBy, sort_order: sortOrder, file_type: filters.file_type,
    uploader: filters.uploader, ...range.params })
  if (currentDir) params.set('directory_id', currentDir.id)
  else if (scope === 'public' && !keyword) params.set('directory_id', 'root')
  const list = useResource(range.error ? null : `/files/?${params}`)
  const options = useResource(`/files/filter-options?scope=${scope}`)
  const changePage = next => { setSelected([]); setPage(next) }

  return {
    files: list.data?.items || [], total: list.data?.total || 0, pages: list.data?.pages || 0,
    loading: list.loading, loadError: range.error || list.error || dirs.error || options.error, dirs: dirs.data || [],
    filterOptions: options.data || { file_types: [], uploaders: [] },
    page, setPage: changePage, currentDir, path, selected, setSelected,
    navigate(next) { setPath(next); changePage(1) },
    hasFilters: keyword || search || Object.values(filters).some(Boolean),
    search, setSearch, sortBy, sortOrder, filters,
    fetchFiles() { list.refresh(); dirs.refresh(); options.refresh() },
    fetchDirs: dirs.refresh,
    totalSize: list.data?.total_size,
    handleSearch(event) {
      event.preventDefault()
      setKeyword(search.trim())
      changePage(1)
      if (keyword === search.trim() && page === 1) list.refresh()
    },
    handleFilterChange(key, value) {
      setFilters(prev => ({ ...prev, [key]: value }))
      changePage(1)
    },
    handleSort(key) {
      setSortOrder(sortBy === key && sortOrder === 'desc' ? 'asc' : 'desc')
      setSortBy(key)
      changePage(1)
    },
    clearDates() {
      setFilters(prev => ({ ...prev, startTime: '', endTime: '' }))
      changePage(1)
    },
    resetFilters() {
      setFilters(emptyFilters)
      setSortBy('created_at')
      setSortOrder('desc')
      setKeyword('')
      setSearch('')
      changePage(1)
    },
  }
}
