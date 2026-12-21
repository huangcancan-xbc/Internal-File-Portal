import { useCallback, useEffect, useState } from 'react'
import { api } from './client.js'

// Keep the previous result on refresh, but never display data from a different URL.
export function useResource(path, refreshKey) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState(null)
  const refresh = useCallback(() => setRevision(n => n + 1), [])

  useEffect(() => {
    if (!path) return
    let active = true
    api(path).then(({ data }) => {
      if (active) setResult({ path, revision, data })
    }).catch(err => {
      if (active) setResult({ path, revision, error: err.message || '加载失败' })
    })
    return () => { active = false }
  }, [path, revision, refreshKey])

  const current = result?.path === path ? result : null
  return { data: current?.data, error: current?.error, loading: !!path && current?.revision !== revision, refresh }
}
