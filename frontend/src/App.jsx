import { useState, useRef, useCallback } from 'react'
import SplashScreen from './components/SplashScreen'
import TopBar from './components/TopBar'
import FileExplorer from './components/FileExplorer'
import PreviewFrame from './components/PreviewFrame'
import FileViewer from './components/FileViewer'
import Terminal from './components/Terminal'
import AiChat from './components/AiChat'

export default function App() {
  const [sandbox, setSandbox] = useState(null)
  const [status, setStatus] = useState('ready')

  const [activeTab, setActiveTab] = useState('preview')
  const [activeFile, setActiveFile] = useState(null)
  const [fileRefreshKey, setFileRefreshKey] = useState(0)

  const [chatWidth, setChatWidth] = useState(370)
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [terminalHeight, setTerminalHeight] = useState(210)

  const isDraggingH = useRef(false)
  const dragStartX = useRef(0)
  const dragStartW = useRef(0)

  const isDraggingV = useRef(false)
  const dragStartY = useRef(0)
  const dragStartH = useRef(0)

  const handleSandboxCreated = useCallback((data) => {
    const domain = import.meta.env.VITE_SANDBOX_DOMAIN || 'localhost'
    const protocol = domain === 'localhost' ? 'http' : 'https'
    const agentBase = `${protocol}://${data.sandboxId}.agent.${domain}`
    setSandbox({ sandboxId: data.sandboxId, previewUrl: data.previewUrl, agentBase })
    setStatus('ready')
  }, [])

  const handleFilesChanged = useCallback(() => {
    setFileRefreshKey((k) => k + 1)
  }, [])

  const handleFileSelect = useCallback((path) => {
    setActiveFile(path)
    setActiveTab('files')
  }, [])

  const handleChatDragStart = (e) => {
    isDraggingH.current = true
    dragStartX.current = e.clientX
    dragStartW.current = chatWidth

    const onMove = (ev) => {
      if (!isDraggingH.current) return
      const delta = ev.clientX - dragStartX.current
      setChatWidth(Math.min(Math.max(dragStartW.current + delta, 300), 540))
    }
    const onUp = () => {
      isDraggingH.current = false
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  const handleTerminalDragStart = (e) => {
    isDraggingV.current = true
    dragStartY.current = e.clientY
    dragStartH.current = terminalHeight

    const onMove = (ev) => {
      if (!isDraggingV.current) return
      const delta = dragStartY.current - ev.clientY
      setTerminalHeight(Math.min(Math.max(dragStartH.current + delta, 110), 460))
    }
    const onUp = () => {
      isDraggingV.current = false
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  if (!sandbox) {
    return <SplashScreen onSandboxCreated={handleSandboxCreated} />
  }

  const { sandboxId, previewUrl, agentBase } = sandbox

  return (
    <div
      className="flex flex-col h-full w-full overflow-hidden"
      style={{ background: 'var(--bg-canvas)' }}
    >
      <TopBar
        sandboxId={sandboxId}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        status={status}
        terminalOpen={terminalOpen}
        onToggleTerminal={() => setTerminalOpen((o) => !o)}
      />

      {/* Lovable layout: Left AI Chat + Right Preview/Code Stage */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: AI Chat */}
        <div className="shrink-0 overflow-hidden h-full" style={{ width: `${chatWidth}px` }}>
          <AiChat sandboxId={sandboxId} onFilesChanged={handleFilesChanged} />
        </div>

        {/* Vertical resize handle */}
        <div
          className="w-1.5 shrink-0 flex items-center justify-center cursor-col-resize select-none group transition-colors"
          style={{ background: 'transparent' }}
          onMouseDown={handleChatDragStart}
          title="Drag to resize chat panel"
        >
          <div
            className="h-10 w-0.5 rounded-full transition-colors group-hover:bg-[#b5afa2]"
            style={{ background: 'transparent' }}
          />
        </div>

        {/* Right: Workspace Stage */}
        <div
          className="flex flex-col flex-1 overflow-hidden p-2.5 pl-1 gap-2"
          style={{ background: 'var(--bg-subtle)' }}
        >
          <div className="flex-1 overflow-hidden min-h-0">
            {activeTab === 'preview' ? (
              <PreviewFrame previewUrl={previewUrl} />
            ) : (
              <div
                className="flex h-full w-full rounded-xl overflow-hidden"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-strong)',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                <FileExplorer
                  agentBase={agentBase}
                  activeFile={activeFile}
                  onFileSelect={handleFileSelect}
                  refreshKey={fileRefreshKey}
                />
                <FileViewer agentBase={agentBase} filePath={activeFile} />
              </div>
            )}
          </div>

          {terminalOpen && (
            <>
              <div
                className="h-1.5 shrink-0 flex items-center justify-center cursor-row-resize select-none group"
                onMouseDown={handleTerminalDragStart}
                title="Drag to resize terminal"
              >
                <div
                  className="w-12 h-1 rounded-full transition-colors"
                  style={{ background: 'var(--border-strong)' }}
                />
              </div>
              <div className="shrink-0 overflow-hidden" style={{ height: `${terminalHeight}px` }}>
                <Terminal sandboxId={sandboxId} onClose={() => setTerminalOpen(false)} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
