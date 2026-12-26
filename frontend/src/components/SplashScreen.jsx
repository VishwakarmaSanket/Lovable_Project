import { useState, useEffect } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  FolderGit2,
  Loader2,
  AlertCircle,
  Sparkles,
  LogIn,
} from 'lucide-react'
import BrandLogo from './BrandLogo'

const STARTER_IDEAS = [
  'Portfolio Site',
  'SaaS Landing',
  'Task Dashboard',
  'Pricing Page',
]

export default function SplashScreen({ onSandboxCreated }) {
  const [loading, setLoading] = useState(false)
  const [loadingProjectId, setLoadingProjectId] = useState(null)
  const [error, setError] = useState(null)
  const [title, setTitle] = useState('')
  const [loadingStep, setLoadingStep] = useState('')

  const [projects, setProjects] = useState([])
  const [projectsLoading, setProjectsLoading] = useState(true)

  useEffect(() => {
    const fetchProjects = async () => {
      try {
        const res = await fetch('/api/sandbox/project', { credentials: 'include' })
        if (res.ok) {
          const data = await res.json()
          setProjects(data.projects || [])
        }
      } catch {
        // User may not be logged in yet
      } finally {
        setProjectsLoading(false)
      }
    }
    fetchProjects()
  }, [])

  const handleOpenProject = async (projectId) => {
    setLoadingProjectId(projectId)
    setError(null)
    try {
      const sandboxRes = await fetch('/api/sandbox/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ projectId }),
      })
      if (!sandboxRes.ok) throw new Error(`Failed to start sandbox (${sandboxRes.status})`)
      const sandboxData = await sandboxRes.json()
      onSandboxCreated(sandboxData)
    } catch (err) {
      setError(err.message || 'Failed to start sandbox')
      setLoadingProjectId(null)
    }
  }

  const handleCreate = async () => {
    const projectTitle = title.trim()
    if (!projectTitle) {
      setError('Please enter a project name')
      return
    }
    setLoading(true)
    setError(null)
    try {
      setLoadingStep('project')
      const projectRes = await fetch('/api/sandbox/project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: projectTitle }),
      })
      if (!projectRes.ok) throw new Error(`Failed to create project (${projectRes.status})`)
      const projectData = await projectRes.json()
      const projectId = projectData.project._id

      setLoadingStep('sandbox')
      const sandboxRes = await fetch('/api/sandbox/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ projectId }),
      })
      if (!sandboxRes.ok) throw new Error(`Failed to start sandbox (${sandboxRes.status})`)
      const sandboxData = await sandboxRes.json()
      onSandboxCreated(sandboxData)
    } catch (err) {
      setError(err.message || 'Failed to create sandbox')
      setLoading(false)
      setLoadingStep('')
    }
  }

  const isAnyLoading = loading || loadingProjectId !== null

  return (
    <div className="lv-mesh-bg relative flex flex-col h-full w-full overflow-y-auto">
      {/* Top minimal navigation */}
      <header className="flex items-center justify-between px-6 py-4 shrink-0 w-full max-w-6xl mx-auto">
        <div className="flex items-center gap-2.5">
          <BrandLogo size={26} />
          <span
            className="text-[18px] font-bold"
            style={{ color: 'var(--ink)', letterSpacing: '-0.03em' }}
          >
            Lovable
          </span>
          <span
            className="text-[11px] font-medium px-2 py-0.5 rounded-full"
            style={{
              background: 'rgba(28, 28, 28, 0.06)',
              color: 'var(--ink-secondary)',
            }}
          >
            Sandbox IDE
          </span>
        </div>

        <a
          href="/api/auth/google"
          className="lv-btn-surface inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[13px] font-medium no-underline"
        >
          <LogIn size={14} strokeWidth={2} />
          <span>Sign in with Google</span>
        </a>
      </header>

      {/* Main centered hero */}
      <main className="flex-1 flex flex-col items-center justify-center px-5 pb-16 pt-6 w-full max-w-3xl mx-auto">
        <div className="w-full flex flex-col items-center text-center animate-fadeIn">
          {/* Editorial display headline */}
          <h1
            className="text-[40px] sm:text-[54px] font-semibold leading-[1.08] mb-3.5"
            style={{ color: 'var(--ink)', letterSpacing: '-0.035em' }}
          >
            Build something{' '}
            <span
              style={{
                background: 'linear-gradient(120deg, #FE7B02 0%, #FF0178 52%, #4B73FF 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text',
              }}
            >
              Lovable
            </span>
          </h1>

          <p
            className="text-[16px] sm:text-[18px] mb-9 max-w-2xl leading-relaxed"
            style={{ color: 'var(--ink-secondary)' }}
          >
            Spin up an isolated React sandbox and build apps with AI.
          </p>

          {/* Tactile Composer Card */}
          {!isAnyLoading ? (
            <div className="w-full max-w-xl">
              <div
                className="w-full rounded-2xl p-3.5 transition-all"
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-strong)',
                  boxShadow: 'var(--shadow-composer)',
                }}
                onFocusCapture={(e) => {
                  e.currentTarget.style.borderColor = 'var(--border-focus)'
                }}
                onBlurCapture={(e) => {
                  e.currentTarget.style.borderColor = 'var(--border-strong)'
                }}
              >
                <input
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value)
                    setError(null)
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
                  placeholder="Name your new project…"
                  aria-label="New project name"
                  className="w-full bg-transparent outline-none px-2 py-2 text-[16px]"
                  style={{ color: 'var(--ink)' }}
                  autoFocus={projects.length === 0}
                />

                <div className="flex items-center justify-between pt-3 px-1">
                  <div
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium"
                    style={{
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <Sparkles size={13} strokeWidth={2} style={{ color: '#FF0178' }} />
                    <span>React + Vite Sandbox</span>
                  </div>

                  <button
                    type="button"
                    onClick={handleCreate}
                    disabled={!title.trim()}
                    className="lv-btn-primary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-medium cursor-pointer"
                    aria-label="Create new project"
                  >
                    <span>Create</span>
                    <ArrowUp size={15} strokeWidth={2.4} />
                  </button>
                </div>
              </div>

              {/* Starter suggestion pills */}
              <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                {STARTER_IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    onClick={() => {
                      setTitle(idea)
                      setError(null)
                    }}
                    className="px-3 py-1.5 rounded-full text-[12.5px] font-medium cursor-pointer transition-colors"
                    style={{
                      background: 'rgba(255, 255, 255, 0.72)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--ink-secondary)',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = '#ffffff'
                      e.currentTarget.style.color = 'var(--ink)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'rgba(255, 255, 255, 0.72)'
                      e.currentTarget.style.color = 'var(--ink-secondary)'
                    }}
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div
              className="flex flex-col items-center gap-3 px-8 py-6 rounded-2xl w-full max-w-sm"
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-strong)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <Loader2
                size={24}
                className="animate-spin"
                style={{ color: 'var(--ink)' }}
              />
              <div className="text-[14.5px] font-semibold" style={{ color: 'var(--ink)' }}>
                {loadingProjectId
                  ? 'Starting sandbox…'
                  : loadingStep === 'project'
                    ? 'Creating project…'
                    : 'Spinning up workspace…'}
              </div>
              <p className="text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
                Provisioning your isolated Kubernetes Pod
              </p>
            </div>
          )}

          {/* Error banner */}
          {error && (
            <div
              className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[13px] font-medium"
              style={{
                background: 'var(--status-err-bg)',
                border: '1px solid rgba(220, 38, 38, 0.25)',
                color: 'var(--status-err)',
              }}
            >
              <AlertCircle size={15} strokeWidth={2} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Recent Projects Grid */}
          {!isAnyLoading && (projectsLoading || projects.length > 0) && (
            <section className="w-full max-w-2xl mt-12 text-left">
              <div className="flex items-center justify-between mb-3 px-1">
                <h2
                  className="text-[12px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  Recent Projects
                </h2>
                {!projectsLoading && (
                  <span className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
                    {projects.length} {projects.length === 1 ? 'project' : 'projects'}
                  </span>
                )}
              </div>

              {projectsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2
                    size={18}
                    className="animate-spin"
                    style={{ color: 'var(--ink-muted)' }}
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {projects.map((project) => (
                    <button
                      key={project._id}
                      type="button"
                      onClick={() => handleOpenProject(project._id)}
                      disabled={isAnyLoading}
                      className="group flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl text-left cursor-pointer transition-all"
                      style={{
                        background: 'rgba(252, 251, 248, 0.88)',
                        border: '1px solid var(--border-strong)',
                        boxShadow: 'var(--shadow-pill)',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = '#ffffff'
                        e.currentTarget.style.borderColor = 'rgba(28, 28, 28, 0.28)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'rgba(252, 251, 248, 0.88)'
                        e.currentTarget.style.borderColor = 'var(--border-strong)'
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                          style={{
                            background: 'var(--bg-subtle)',
                            border: '1px solid var(--border)',
                            color: 'var(--ink-secondary)',
                          }}
                        >
                          <FolderGit2 size={16} strokeWidth={1.9} />
                        </div>
                        <span
                          className="text-[14px] font-medium truncate"
                          style={{ color: 'var(--ink)' }}
                        >
                          {project.title}
                        </span>
                      </div>

                      {loadingProjectId === project._id ? (
                        <Loader2
                          size={15}
                          className="animate-spin shrink-0"
                          style={{ color: 'var(--ink-muted)' }}
                        />
                      ) : (
                        <ArrowUpRight
                          size={16}
                          strokeWidth={2}
                          className="shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                          style={{ color: 'var(--ink-muted)' }}
                        />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  )
}
