import {
  Eye,
  Code2,
  TerminalSquare,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react'
import BrandLogo from './BrandLogo'

export default function TopBar({
  sandboxId,
  activeTab,
  onTabChange,
  status,
  terminalOpen,
  onToggleTerminal,
}) {
  const shortId = sandboxId ? sandboxId.slice(0, 8) : ''

  const statusMeta = {
    ready: {
      label: 'Ready',
      color: 'var(--status-ok)',
      bg: 'var(--status-ok-bg)',
      icon: CheckCircle2,
    },
    loading: {
      label: 'Working',
      color: 'var(--status-warn)',
      bg: 'rgba(217, 119, 6, 0.1)',
      icon: Loader2,
      spin: true,
    },
    error: {
      label: 'Error',
      color: 'var(--status-err)',
      bg: 'var(--status-err-bg)',
      icon: AlertCircle,
    },
  }
  const s = statusMeta[status] || statusMeta.ready
  const StatusIcon = s.icon

  return (
    <header
      className="flex items-center justify-between px-3.5 shrink-0 select-none"
      style={{
        height: '52px',
        background: 'var(--bg-canvas)',
        borderBottom: '1px solid var(--border)',
      }}
    >
      {/* Left: Brand & Sandbox ID pill */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2">
          <BrandLogo size={22} />
          <span
            className="text-[14.5px] font-semibold tracking-tight"
            style={{ color: 'var(--ink)', letterSpacing: '-0.02em' }}
          >
            Lovable
          </span>
        </div>

        <span
          className="h-4 w-px shrink-0"
          style={{ background: 'var(--border-strong)' }}
        />

        {sandboxId && (
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full min-w-0"
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
            }}
            title={sandboxId}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ background: s.color }}
            />
            <span
              className="text-[11.5px] font-medium truncate"
              style={{ color: 'var(--ink-secondary)', fontFamily: 'var(--font-mono)' }}
            >
              {shortId}
            </span>
          </div>
        )}
      </div>

      {/* Center: Preview / Code Segmented Toggle */}
      <nav
        aria-label="Workspace view"
        className="flex items-center gap-0.5 p-1 rounded-xl"
        style={{
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border)',
        }}
      >
        {[
          { id: 'preview', label: 'Preview', icon: Eye },
          { id: 'files', label: 'Code', icon: Code2 },
        ].map((tab) => {
          const Icon = tab.icon
          const active = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-lg transition-all cursor-pointer"
              style={
                active
                  ? {
                      background: 'var(--bg-elevated)',
                      color: 'var(--ink)',
                      boxShadow: 'var(--shadow-pill)',
                      border: '1px solid var(--border)',
                    }
                  : {
                      color: 'var(--ink-muted)',
                      border: '1px solid transparent',
                    }
              }
            >
              <Icon size={14} strokeWidth={2} />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </nav>

      {/* Right: Terminal toggle + status pill */}
      <div className="flex items-center gap-2 shrink-0">
        {onToggleTerminal && (
          <button
            type="button"
            onClick={onToggleTerminal}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-[12.5px] font-medium rounded-lg cursor-pointer transition-colors"
            style={
              terminalOpen
                ? {
                    background: 'var(--ink)',
                    color: '#fcfbf8',
                    boxShadow: 'var(--shadow-tactile)',
                  }
                : {
                    background: 'var(--bg-elevated)',
                    color: 'var(--ink-secondary)',
                    border: '1px solid var(--border-strong)',
                  }
            }
            title={terminalOpen ? 'Hide terminal' : 'Show terminal'}
          >
            <TerminalSquare size={14} strokeWidth={1.9} />
            <span className="hidden sm:inline">Terminal</span>
          </button>
        )}

        <div
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium"
          style={{ background: s.bg, color: s.color }}
        >
          <StatusIcon
            size={13}
            strokeWidth={2.2}
            className={s.spin ? 'animate-spin' : ''}
          />
          <span>{s.label}</span>
        </div>
      </div>
    </header>
  )
}
