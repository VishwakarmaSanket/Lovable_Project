import { useEffect, useRef, useState, useCallback } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { io } from 'socket.io-client'
import { Terminal as TerminalIcon, X } from 'lucide-react'

export default function Terminal({ sandboxId, onClose }) {
  const containerRef = useRef(null)
  const termRef = useRef(null)
  const fitAddonRef = useRef(null)
  const socketRef = useRef(null)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState(null)

  const initTerminal = useCallback(() => {
    if (!containerRef.current || termRef.current) return

    const term = new XTerm({
      theme: {
        background: '#1c1b18',
        foreground: '#f2efe9',
        cursor: '#fe7b02',
        cursorAccent: '#1c1b18',
        selectionBackground: 'rgba(254, 123, 2, 0.25)',
        black: '#2e2c27',
        red: '#ef4444',
        green: '#4ade80',
        yellow: '#fbbf24',
        blue: '#60a5fa',
        magenta: '#f472b6',
        cyan: '#38bdf8',
        white: '#e7e3da',
        brightBlack: '#78716c',
        brightRed: '#f87171',
        brightGreen: '#86efac',
        brightYellow: '#fde68a',
        brightBlue: '#93c5fd',
        brightMagenta: '#f9a8d4',
        brightCyan: '#7dd3fc',
        brightWhite: '#fcfbf8',
      },
      fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
      fontSize: 12.5,
      lineHeight: 1.55,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 5000,
      allowProposedApi: true,
    })

    const fitAddon = new FitAddon()
    const webLinksAddon = new WebLinksAddon()
    term.loadAddon(fitAddon)
    term.loadAddon(webLinksAddon)
    term.open(containerRef.current)
    fitAddon.fit()

    termRef.current = term
    fitAddonRef.current = fitAddon

    term.writeln('\x1b[38;5;208mLovable Sandbox Terminal\x1b[0m')
    term.writeln('\x1b[90mConnecting to sandbox…\x1b[0m')

    return term
  }, [])

  const connectSocket = useCallback(
    (term) => {
      if (!sandboxId || !term) return

      const domain = import.meta.env.VITE_SANDBOX_DOMAIN || 'localhost'
      const protocol = domain === 'localhost' ? 'http' : 'https'
      const agentHost = `${protocol}://${sandboxId}.agent.${domain}`

      try {
        const socket = io(agentHost, {
          transports: ['websocket', 'polling'],
          reconnectionAttempts: 5,
          reconnectionDelay: 1000,
        })

        socketRef.current = socket

        socket.on('connect', () => {
          setConnected(true)
          setError(null)
          term.writeln('\x1b[32mConnected to sandbox shell\x1b[0m')
          term.writeln('')
        })

        socket.on('disconnect', () => {
          setConnected(false)
          term.writeln('\r\n\x1b[33mDisconnected. Reconnecting…\x1b[0m')
        })

        socket.on('connect_error', (err) => {
          setConnected(false)
          setError('Connection failed')
          term.writeln(`\r\n\x1b[31mConnection error: ${err.message}\x1b[0m`)
        })

        socket.on('terminal-output', (data) => {
          term.write(data)
        })

        term.onData((data) => {
          socket.emit('terminal-input', data)
        })
      } catch (err) {
        queueMicrotask(() => setError(err.message))
      }
    },
    [sandboxId],
  )

  useEffect(() => {
    const term = initTerminal()
    if (term) connectSocket(term)

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect()
        socketRef.current = null
      }
      if (termRef.current) {
        termRef.current.dispose()
        termRef.current = null
      }
    }
  }, [initTerminal, connectSocket])

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (fitAddonRef.current) {
        try {
          fitAddonRef.current.fit()
        } catch {
          /* ignore fit errors during unmount */
        }
      }
    })
    if (containerRef.current) observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      className="flex flex-col h-full rounded-xl overflow-hidden"
      style={{
        background: '#1c1b18',
        border: '1px solid #35322c',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div
        className="flex items-center justify-between px-3 shrink-0"
        style={{
          height: '36px',
          background: '#25231f',
          borderBottom: '1px solid #35322c',
        }}
      >
        <div className="flex items-center gap-2">
          <TerminalIcon size={13} strokeWidth={2} style={{ color: '#a8a29e' }} />
          <span className="text-[12px] font-medium" style={{ color: '#e7e3da' }}>
            Terminal
          </span>
        </div>

        <div className="flex items-center gap-3">
          {error && (
            <span className="text-[11.5px]" style={{ color: '#f87171' }}>
              {error}
            </span>
          )}
          <div className="flex items-center gap-1.5">
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: connected ? '#4ade80' : '#f87171' }}
            />
            <span className="text-[11.5px]" style={{ color: '#a8a29e' }}>
              {connected ? 'Connected' : 'Disconnected'}
            </span>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md cursor-pointer transition-colors"
              style={{ color: '#a8a29e' }}
              title="Close terminal"
              aria-label="Close terminal"
            >
              <X size={13} strokeWidth={2} />
            </button>
          )}
        </div>
      </div>

      <div ref={containerRef} className="flex-1 overflow-hidden" />
    </div>
  )
}
