import { useState, useRef, useEffect, useCallback } from 'react'
import {
  ArrowUp,
  Loader2,
  FolderSearch,
  FileText,
  FilePenLine,
  FilePlus2,
  CheckCircle2,
  MessageSquare,
  Sparkles,
} from 'lucide-react'
import BrandLogo from './BrandLogo'

function TypingIndicator() {
  return (
    <div className="flex items-center gap-1 px-1 py-1.5">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-1.5 h-1.5 rounded-full inline-block"
          style={{
            background: 'var(--ink-muted)',
            animation: 'typing-dot 1.2s ease-in-out infinite',
            animationDelay: `${i * 0.18}s`,
          }}
        />
      ))}
    </div>
  )
}

const ACTIVITY_META = {
  listing: { icon: FolderSearch, color: 'var(--ink-secondary)' },
  reading: { icon: FileText, color: '#2563eb' },
  updating: { icon: FilePenLine, color: '#d97706' },
  creating: { icon: FilePlus2, color: '#7c3aed' },
  success: { icon: CheckCircle2, color: '#16a34a' },
  info: { icon: MessageSquare, color: 'var(--ink-muted)' },
}

function ActivityLog({ lines }) {
  if (!lines.length) return null
  return (
    <div
      className="mt-2.5 rounded-xl overflow-hidden"
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border)',
      }}
    >
      {lines.map((line, i) => {
        const meta = ACTIVITY_META[line.type] || ACTIVITY_META.info
        const Icon = meta.icon
        return (
          <div
            key={i}
            className="flex items-start gap-2 px-3 py-1.5"
            style={{
              borderBottom: i < lines.length - 1 ? '1px solid var(--border)' : 'none',
            }}
          >
            <Icon
              size={13}
              strokeWidth={2}
              className="shrink-0 mt-[3px]"
              style={{ color: meta.color }}
            />
            <span
              className="text-[11.5px] leading-relaxed break-all"
              style={{ color: 'var(--ink-secondary)', fontFamily: 'var(--font-mono)' }}
            >
              {line.text}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function Message({ msg }) {
  const isUser = msg.role === 'user'

  if (isUser) {
    return (
      <div className="flex justify-end animate-fadeIn">
        <div className="max-w-[88%]">
          <div
            className="px-3.5 py-2.5 rounded-2xl text-[13.5px] leading-relaxed whitespace-pre-wrap"
            style={{
              background: '#ebe7de',
              color: 'var(--ink)',
              borderBottomRightRadius: '6px',
            }}
          >
            {msg.content}
          </div>
          <div
            className="text-[10.5px] mt-1 px-1 text-right"
            style={{ color: 'var(--ink-faint)' }}
          >
            {new Date(msg.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-start gap-2.5 animate-fadeIn">
      <div
        className="w-6 h-6 rounded-lg shrink-0 mt-0.5 flex items-center justify-center"
        style={{
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border)',
          boxShadow: 'var(--shadow-pill)',
        }}
      >
        <BrandLogo size={14} />
      </div>
      <div className="flex-1 min-w-0">
        <div
          className="text-[13.5px] leading-[1.6] whitespace-pre-wrap"
          style={{ color: 'var(--ink)' }}
        >
          {msg.content}
        </div>
        {msg.activity && msg.activity.length > 0 && <ActivityLog lines={msg.activity} />}
        <div className="text-[10.5px] mt-1.5" style={{ color: 'var(--ink-faint)' }}>
          {new Date(msg.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      </div>
    </div>
  )
}

function parseActivityLine(line) {
  if (!line.trim()) return null
  if (line.startsWith('Listing files')) return { type: 'listing', text: line }
  if (line.startsWith('Reading files')) return { type: 'reading', text: line }
  if (line.startsWith('Updating files')) return { type: 'updating', text: line }
  if (line.startsWith('Creating files')) return { type: 'creating', text: line }
  if (line.toLowerCase().includes('success') || line.toLowerCase().includes('completed')) {
    return { type: 'success', text: line }
  }
  return { type: 'info', text: line }
}

export default function AiChat({ sandboxId, onFilesChanged }) {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content:
        "I'm ready to build inside your sandbox. Describe a page, component, or change and I'll inspect your files, validate syntax, and update the live preview.",
      activity: [],
      time: Date.now(),
    },
  ])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const bottomRef = useRef(null)
  const textareaRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const sendMessage = useCallback(async () => {
    const text = input.trim()
    if (!text || streaming || !sandboxId) return

    setInput('')
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
    setStreaming(true)

    const userMsg = { role: 'user', content: text, activity: [], time: Date.now() }
    setMessages((prev) => [...prev, userMsg])

    const aiMsgId = Date.now() + 1
    setMessages((prev) => [
      ...prev,
      { id: aiMsgId, role: 'assistant', content: '', activity: [], time: Date.now(), pending: true },
    ])

    let aiContent = ''
    let activityLines = []

    try {
      const response = await fetch('/api/ai/invoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ message: text, projectId: sandboxId }),
      })

      if (!response.ok) throw new Error(`Server error: ${response.status}`)

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      const updateMsg = () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiMsgId
              ? { ...m, content: aiContent || 'Working on your changes…', activity: [...activityLines], pending: !aiContent }
              : m,
          ),
        )
      }

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split('\n\n')
        buffer = parts.pop() || ''

        for (const part of parts) {
          const lines = part.split('\n')
          for (const rawLine of lines) {
            const line = rawLine.startsWith('data: ') ? rawLine.slice(6) : rawLine
            if (!line.trim()) continue
            const parsed = parseActivityLine(line)
            if (parsed) {
              activityLines = [...activityLines, parsed]
              if (parsed.type === 'info' && line.length > 30) {
                aiContent = line
              }
            }
            updateMsg()
          }
        }
      }

      if (!aiContent) {
        const updates = activityLines.filter((l) => l.type === 'success')
        aiContent = updates.length
          ? 'Done! Your files have been updated and the preview is refreshing.'
          : 'Changes applied to your project.'
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === aiMsgId
            ? { ...m, content: aiContent, activity: activityLines, pending: false }
            : m,
        ),
      )

      onFilesChanged?.()
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === aiMsgId
            ? { ...m, content: `Error: ${err.message}`, activity: activityLines, pending: false }
            : m,
        ),
      )
    } finally {
      setStreaming(false)
    }
  }, [input, streaming, sandboxId, onFilesChanged])

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  return (
    <aside
      className="flex flex-col h-full w-full"
      style={{
        background: 'var(--bg-canvas)',
        borderRight: '1px solid var(--border)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 shrink-0"
        style={{ height: '42px', borderBottom: '1px solid var(--border)' }}
      >
        <div className="flex items-center gap-2">
          <Sparkles size={14} strokeWidth={2} style={{ color: '#FF0178' }} />
          <span className="text-[13px] font-semibold" style={{ color: 'var(--ink)' }}>
            Chat
          </span>
        </div>
        <span
          className="text-[11px] font-medium px-2 py-0.5 rounded-full"
          style={{
            background: streaming ? 'rgba(255, 1, 120, 0.08)' : 'var(--bg-subtle)',
            color: streaming ? '#be123c' : 'var(--ink-muted)',
          }}
        >
          {streaming ? 'Building…' : 'Idle'}
        </span>
      </div>

      {/* Messages list */}
      <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-5">
        {messages.map((msg, i) => (
          <div key={msg.id || i}>
            {msg.pending && !msg.content ? (
              <div className="flex items-start gap-2.5">
                <div
                  className="w-6 h-6 rounded-lg shrink-0 mt-0.5 flex items-center justify-center"
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border)',
                    boxShadow: 'var(--shadow-pill)',
                  }}
                >
                  <BrandLogo size={14} />
                </div>
                <div className="flex-1 min-w-0">
                  <TypingIndicator />
                  {msg.activity && msg.activity.length > 0 && (
                    <ActivityLog lines={msg.activity} />
                  )}
                </div>
              </div>
            ) : (
              <Message msg={msg} />
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Tactile bottom composer */}
      <div className="shrink-0 px-3 pb-3 pt-2">
        <div
          className="rounded-2xl p-2.5 transition-all"
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-card)',
          }}
          onFocusCapture={(e) => {
            e.currentTarget.style.borderColor = 'var(--border-focus)'
          }}
          onBlurCapture={(e) => {
            e.currentTarget.style.borderColor = 'var(--border-strong)'
          }}
        >
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={sandboxId ? 'Ask Lovable to build or edit…' : 'Create a sandbox first…'}
            disabled={!sandboxId || streaming}
            rows={2}
            className="w-full resize-none text-[13.5px] outline-none bg-transparent px-1.5 py-1"
            style={{
              color: 'var(--ink)',
              maxHeight: '140px',
              lineHeight: '1.5',
            }}
            onInput={(e) => {
              e.target.style.height = 'auto'
              e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px'
            }}
          />

          <div className="flex items-center justify-between pt-1.5 px-1">
            <span className="text-[11px]" style={{ color: 'var(--ink-faint)' }}>
              Enter to send · Shift+Enter newline
            </span>
            <button
              type="button"
              onClick={sendMessage}
              disabled={!input.trim() || !sandboxId || streaming}
              aria-label="Send prompt"
              className="lv-btn-primary w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
            >
              {streaming ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <ArrowUp size={16} strokeWidth={2.3} />
              )}
            </button>
          </div>
        </div>
      </div>
    </aside>
  )
}
