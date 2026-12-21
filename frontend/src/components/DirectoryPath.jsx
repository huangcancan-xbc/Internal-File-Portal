import { Fragment } from 'react'
import { ArrowUp, ChevronRight } from 'lucide-react'

export default function DirectoryPath({ path, navigate, rootLabel }) {
  return (
    <nav className="flex items-center flex-wrap gap-1 text-sm" aria-label="目录位置">
      {path.length > 0 && (
        <button type="button" className="icon-button" title="上级目录" aria-label="上级目录"
          onClick={() => navigate(path.slice(0, -1))}><ArrowUp size={16} /></button>
      )}
      <button type="button" className="text-button" onClick={() => navigate([])}>{rootLabel}</button>
      {path.map((dir, i) => (
        <Fragment key={dir.id}>
          <ChevronRight className="shrink-0" size={14} />
          {i === path.length - 1
            ? <span className="break-all" aria-current="page">{dir.name}</span>
            : <button type="button" className="text-button break-all"
                onClick={() => navigate(path.slice(0, i + 1))}>{dir.name}</button>}
        </Fragment>
      ))}
    </nav>
  )
}
