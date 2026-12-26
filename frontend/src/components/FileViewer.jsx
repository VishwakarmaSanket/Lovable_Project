import { useState, useEffect } from 'react'
import { FileCode2, Copy, Check, Loader2, AlertCircle } from 'lucide-react'

const LANGUAGE_MAP = {
  js: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  tsx: 'tsx',
  css: 'css',
  html: 'html',
  json: 'json',
  md: 'markdown',
  py: 'python',
  sh: 'bash',
  yml: 'yaml',
  yaml: 'yaml',
}

function getLanguage(filename) {
  const ext = filename.split('.').pop()?.toLowerCase()
  return LANGUAGE_MAP[ext] || 'text'
}

export default function FileViewer({ agentBase, filePath }) {
  const [content, setContent] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!agentBase || !filePath) return
    const fetchFile = async () => {
      setLoading(true)
      setError(null)
      setContent(null)
      setCopied(false)
      try {
        const res = await fetch(`${agentBase}/read-files?files=${encodeURIComponent(filePath)}`)
        const data = await res.json()
        const fileData = data.files?.[0]
        if (fileData) {
          const fileContent = Object.values(fileData)[0]
          setContent(fileContent)
        } else {
          setError('File not found or empty')
        }
      } catch {
        setError('Failed to load file')
      } finally {
        setLoading(false)
      }
    }
    fetchFile()
  }, [agentBase, filePath])

  const handleCopy = async () => {
    if (content === null) return
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch {
      // Clipboard API may be unavailable
    }
  }

  if (!filePath) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full gap-2.5 px-6 text-center"
        style={{ background: 'var(--bg-elevated)', color: 'var(--ink-muted)' }}
      >
        <div
          className="w-11 h-11 rounded-2xl flex items-center justify-center"
          style={{
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
          }}
        >
          <FileCode2 size={20} strokeWidth={1.6} />
        </div>
        <p className="text-[13.5px] font-medium" style={{ color: 'var(--ink-secondary)' }}>
          Select a file to inspect
        </p>
        <p className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
          Choose any file from the sidebar on the left
        </p>
      </div>
    )
  }

  const lines = content !== null ? content.split('\n') : []

  return (
    <div className="flex flex-col h-full flex-1 min-w-0" style={{ background: 'var(--bg-elevated)' }}>
      {/* File tab header */}
      <div
        className="flex items-center justify-between gap-2 px-3 shrink-0"
        style={{
          height: '42px',
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileCode2 size={14} strokeWidth={1.9} className="shrink-0" style={{ color: 'var(--ink-secondary)' }} />
          <span
            className="text-[12.5px] font-medium truncate"
            style={{ color: 'var(--ink)', fontFamily: 'var(--font-mono)' }}
            title={filePath}
          >
            {filePath}
          </span>
          <span
            className="text-[10.5px] font-medium uppercase px-1.5 py-0.5 rounded shrink-0"
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              color: 'var(--ink-muted)',
            }}
          >
            {getLanguage(filePath)}
          </span>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          disabled={content === null || loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-medium lv-btn-ghost cursor-pointer shrink-0 disabled:opacity-40"
        >
          {copied ? (
            <>
              <Check size={13} strokeWidth={2.2} style={{ color: 'var(--status-ok)' }} />
              <span style={{ color: 'var(--status-ok)' }}>Copied</span>
            </>
          ) : (
            <>
              <Copy size={13} strokeWidth={1.9} />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      {/* Code viewport */}
      <div className="flex-1 overflow-auto relative" style={{ background: '#ffffff' }}>
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 size={20} className="animate-spin" style={{ color: 'var(--ink-muted)' }} />
          </div>
        )}
        {error && (
          <div
            className="flex items-center gap-2 p-5 text-[13px]"
            style={{ color: 'var(--status-err)' }}
          >
            <AlertCircle size={15} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {content !== null && !loading && (
          <div
            className="flex min-h-full py-3 text-[12.5px] leading-[1.65]"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            <div
              className="select-none text-right pr-3 pl-4 shrink-0"
              style={{
                color: 'var(--ink-faint)',
                borderRight: '1px solid var(--border)',
              }}
              aria-hidden="true"
            >
              {lines.map((_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <pre className="pl-4 pr-6 m-0 whitespace-pre overflow-x-auto flex-1" style={{ color: 'var(--ink)' }}>
              <code>{content}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  )
}
