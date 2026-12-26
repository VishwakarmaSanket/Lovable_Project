import { useRef, useState } from 'react'
import {
  Globe,
  RotateCw,
  ExternalLink,
  Monitor,
  Tablet,
  Smartphone,
  Loader2,
} from 'lucide-react'

const VIEWPORTS = [
  { id: 'desktop', label: 'Desktop view', width: '100%', icon: Monitor },
  { id: 'tablet', label: 'Tablet view', width: '768px', icon: Tablet },
  { id: 'mobile', label: 'Mobile view', width: '390px', icon: Smartphone },
]

export default function PreviewFrame({ previewUrl }) {
  const iframeRef = useRef(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [viewport, setViewport] = useState('desktop')

  const handleRefresh = () => {
    setLoading(true)
    setRefreshKey((k) => k + 1)
  }

  const currentViewport = VIEWPORTS.find((v) => v.id === viewport) || VIEWPORTS[0]

  return (
    <div
      className="flex flex-col h-full w-full rounded-xl overflow-hidden"
      style={{
        background: 'var(--bg-elevated)',
        border: '1px solid var(--border-strong)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      {/* Browser chrome header */}
      <div
        className="flex items-center gap-2.5 px-3 shrink-0"
        style={{
          height: '42px',
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        {/* Subtle warm window dots */}
        <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#e5e0d5' }} />
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#e5e0d5' }} />
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#e5e0d5' }} />
        </div>

        {/* Address bar */}
        <div
          className="flex-1 flex items-center gap-2 px-2.5 rounded-lg min-w-0"
          style={{
            height: '28px',
            background: 'var(--bg-canvas)',
            border: '1px solid var(--border)',
          }}
        >
          {loading ? (
            <Loader2
              size={13}
              className="animate-spin shrink-0"
              style={{ color: 'var(--ink-muted)' }}
            />
          ) : (
            <Globe size={13} className="shrink-0" style={{ color: 'var(--ink-muted)' }} />
          )}
          <span
            className="text-[11.5px] truncate"
            style={{ color: 'var(--ink-secondary)', fontFamily: 'var(--font-mono)' }}
            title={previewUrl}
          >
            {previewUrl}
          </span>
        </div>

        {/* Responsive viewport switcher */}
        <div
          className="hidden md:flex items-center gap-0.5 p-0.5 rounded-lg shrink-0"
          style={{
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
          }}
        >
          {VIEWPORTS.map((vp) => {
            const Icon = vp.icon
            const active = viewport === vp.id
            return (
              <button
                key={vp.id}
                type="button"
                onClick={() => setViewport(vp.id)}
                title={vp.label}
                aria-label={vp.label}
                className="p-1 rounded-md cursor-pointer transition-all"
                style={
                  active
                    ? {
                        background: 'var(--bg-elevated)',
                        color: 'var(--ink)',
                        boxShadow: 'var(--shadow-pill)',
                      }
                    : { color: 'var(--ink-muted)' }
                }
              >
                <Icon size={13} strokeWidth={1.9} />
              </button>
            )
          })}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleRefresh}
            className="p-1.5 rounded-lg lv-btn-ghost cursor-pointer"
            title="Refresh preview"
            aria-label="Refresh preview"
          >
            <RotateCw size={14} strokeWidth={1.9} />
          </button>
          <a
            href={previewUrl}
            target="_blank"
            rel="noreferrer"
            className="p-1.5 rounded-lg lv-btn-ghost inline-flex"
            title="Open in new tab"
            aria-label="Open preview in new tab"
          >
            <ExternalLink size={14} strokeWidth={1.9} />
          </a>
        </div>
      </div>

      {/* Preview stage */}
      <div
        className="flex-1 flex justify-center overflow-auto relative"
        style={{
          background: viewport === 'desktop' ? '#ffffff' : 'var(--bg-subtle)',
          padding: viewport === 'desktop' ? '0' : '16px',
        }}
      >
        <div
          className="h-full relative transition-all duration-200"
          style={{
            width: currentViewport.width,
            maxWidth: '100%',
            background: '#ffffff',
            borderRadius: viewport === 'desktop' ? '0' : '10px',
            border: viewport === 'desktop' ? 'none' : '1px solid var(--border-strong)',
            boxShadow: viewport === 'desktop' ? 'none' : 'var(--shadow-card)',
            overflow: 'hidden',
          }}
        >
          <iframe
            key={refreshKey}
            ref={iframeRef}
            src={previewUrl}
            className="w-full h-full border-0"
            style={{ background: '#ffffff' }}
            title="Sandbox Preview"
            onLoad={() => setLoading(false)}
          />
        </div>
      </div>
    </div>
  )
}
