import { useState, useEffect, useCallback } from 'react'
import {
  ChevronRight,
  Folder,
  FolderOpen,
  RefreshCw,
  File,
  FileText,
  Image as ImageIcon,
  Lock,
  Loader2,
  AlertCircle,
} from 'lucide-react'
import {
  SiReact,
  SiJavascript,
  SiTypescript,
  SiHtml5,
  SiCss,
  SiVite,
  SiDocker,
  SiMarkdown,
  SiJson,
  SiGit,
} from 'react-icons/si'

function FileTypeIcon({ filename }) {
  const lower = filename.toLowerCase()
  if (lower === 'dockerfile' || lower.endsWith('.dockerfile')) {
    return <SiDocker size={13} color="#2496ed" className="shrink-0" />
  }
  if (lower === '.gitignore') {
    return <SiGit size={13} color="#f05032" className="shrink-0" />
  }
  if (lower.startsWith('.env')) {
    return <Lock size={13} color="#b45309" className="shrink-0" />
  }
  if (lower.startsWith('vite.config')) {
    return <SiVite size={13} color="#646cff" className="shrink-0" />
  }

  const ext = lower.includes('.') ? lower.split('.').pop() : ''
  switch (ext) {
    case 'jsx':
    case 'tsx':
      return <SiReact size={13} color="#0891b2" className="shrink-0" />
    case 'js':
    case 'mjs':
    case 'cjs':
      return <SiJavascript size={12.5} color="#ca8a04" className="shrink-0" />
    case 'ts':
      return <SiTypescript size={12.5} color="#2563eb" className="shrink-0" />
    case 'html':
      return <SiHtml5 size={13} color="#ea580c" className="shrink-0" />
    case 'css':
      return <SiCss size={13} color="#2563eb" className="shrink-0" />
    case 'json':
      return <SiJson size={12.5} color="#52525b" className="shrink-0" />
    case 'md':
      return <SiMarkdown size={13} color="#334155" className="shrink-0" />
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'svg':
    case 'webp':
      return <ImageIcon size={13} color="#7c3aed" className="shrink-0" />
    case 'txt':
      return <FileText size={13} color="#64748b" className="shrink-0" />
    default:
      return <File size={13} color="#78716c" className="shrink-0" />
  }
}

function buildTree(files) {
  const root = {}
  files.forEach((path) => {
    const parts = path.split('/')
    let node = root
    parts.forEach((part, i) => {
      if (!node[part]) node[part] = i === parts.length - 1 ? null : {}
      if (i < parts.length - 1) node = node[part]
    })
  })
  return root
}

function TreeNode({ name, node, depth, agentBase, activeFile, onFileSelect, path }) {
  const [open, setOpen] = useState(depth < 2)
  const isDir = node !== null && typeof node === 'object'
  const fullPath = path ? `${path}/${name}` : name
  const isActive = activeFile === fullPath

  if (isDir) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 w-full text-left py-1 pr-2 rounded-md lv-btn-ghost cursor-pointer text-[13px]"
          style={{ paddingLeft: `${8 + depth * 14}px`, color: 'var(--ink-secondary)' }}
        >
          <ChevronRight
            size={13}
            strokeWidth={2}
            className="shrink-0 transition-transform duration-150"
            style={{
              transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
              color: 'var(--ink-muted)',
            }}
          />
          {open ? (
            <FolderOpen size={14} strokeWidth={1.8} className="shrink-0" style={{ color: '#b45309' }} />
          ) : (
            <Folder size={14} strokeWidth={1.8} className="shrink-0" style={{ color: '#a16207' }} />
          )}
          <span className="truncate font-medium">{name}</span>
        </button>
        {open && (
          <div>
            {Object.entries(node)
              .sort(([nameA, a], [nameB, b]) => {
                const aDir = a !== null && typeof a === 'object'
                const bDir = b !== null && typeof b === 'object'
                if (aDir !== bDir) return bDir - aDir
                return nameA.localeCompare(nameB)
              })
              .map(([childName, childNode]) => (
                <TreeNode
                  key={childName}
                  name={childName}
                  node={childNode}
                  depth={depth + 1}
                  agentBase={agentBase}
                  activeFile={activeFile}
                  onFileSelect={onFileSelect}
                  path={fullPath}
                />
              ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => onFileSelect(fullPath)}
      className="flex items-center gap-2 w-full text-left py-1 pr-2 rounded-md transition-colors cursor-pointer text-[13px]"
      style={{
        paddingLeft: `${24 + depth * 14}px`,
        color: isActive ? 'var(--ink)' : 'var(--ink-secondary)',
        background: isActive ? 'var(--bg-active)' : 'transparent',
        fontWeight: isActive ? 600 : 400,
      }}
      onMouseEnter={(e) => {
        if (!isActive) e.currentTarget.style.background = 'var(--bg-hover)'
      }}
      onMouseLeave={(e) => {
        if (!isActive) e.currentTarget.style.background = 'transparent'
      }}
    >
      <FileTypeIcon filename={name} />
      <span className="truncate">{name}</span>
    </button>
  )
}

export default function FileExplorer({ agentBase, activeFile, onFileSelect, refreshKey }) {
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [tree, setTree] = useState({})

  const fetchFiles = useCallback(async () => {
    if (!agentBase) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`${agentBase}/list-files`)
      const data = await res.json()
      setFiles(data.files || [])
      setTree(buildTree(data.files || []))
    } catch {
      setError('Failed to load files')
    } finally {
      setLoading(false)
    }
  }, [agentBase])

  useEffect(() => {
    if (!agentBase) return
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch(`${agentBase}/list-files`)
        const data = await res.json()
        if (cancelled) return
        setFiles(data.files || [])
        setTree(buildTree(data.files || []))
        setError(null)
      } catch {
        if (!cancelled) setError('Failed to load files')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [agentBase, refreshKey])

  return (
    <aside
      className="flex flex-col h-full shrink-0"
      style={{
        width: '236px',
        minWidth: '210px',
        background: 'var(--bg-surface)',
        borderRight: '1px solid var(--border)',
      }}
    >
      <div
        className="flex items-center justify-between px-3 shrink-0"
        style={{ height: '42px', borderBottom: '1px solid var(--border)' }}
      >
        <span
          className="text-[11.5px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--ink-muted)' }}
        >
          Files
        </span>
        <button
          type="button"
          onClick={fetchFiles}
          className="p-1.5 rounded-md lv-btn-ghost cursor-pointer"
          title="Refresh files"
          aria-label="Refresh files"
        >
          <RefreshCw size={13} strokeWidth={2} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-1.5 py-2">
        {loading ? (
          <div className="flex items-center justify-center h-24">
            <Loader2 size={16} className="animate-spin" style={{ color: 'var(--ink-muted)' }} />
          </div>
        ) : error ? (
          <div
            className="flex items-center gap-1.5 px-2.5 py-3 text-[12px]"
            style={{ color: 'var(--status-err)' }}
          >
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        ) : (
          Object.entries(tree)
            .sort(([nameA, a], [nameB, b]) => {
              const aDir = a !== null && typeof a === 'object'
              const bDir = b !== null && typeof b === 'object'
              if (aDir !== bDir) return bDir - aDir
              return nameA.localeCompare(nameB)
            })
            .map(([name, node]) => (
              <TreeNode
                key={name}
                name={name}
                node={node}
                depth={0}
                agentBase={agentBase}
                activeFile={activeFile}
                onFileSelect={onFileSelect}
                path=""
              />
            ))
        )}
      </div>

      {!loading && files.length > 0 && (
        <div
          className="px-3 py-2 shrink-0 text-[11px]"
          style={{
            borderTop: '1px solid var(--border)',
            color: 'var(--ink-muted)',
          }}
        >
          {files.length} {files.length === 1 ? 'file' : 'files'}
        </div>
      )}
    </aside>
  )
}
