# Lovable

**An AI-assisted, Kubernetes-backed cloud coding sandbox.**

Spin up an isolated React + Vite workspace in its own Kubernetes Pod, chat with an AI frontend engineer that inspects and syntax-checks files before writing, preview changes live with Hot Module Replacement (HMR), and persist code across ephemeral Pod restarts via AWS S3.

<p align="center">
  <strong><a href="docs/textbook.html">Open Mobile-Friendly Docs</a></strong>
  &nbsp;&middot;&nbsp;
  <a href="docs/README.md">Textbook Index (Markdown)</a>
  &nbsp;&middot;&nbsp;
  <a href="docs/print/lovable-complete-textbook.pdf">Complete Textbook PDF (147 pp.)</a>
  &nbsp;&middot;&nbsp;
  <a href="docs/04-guides/run-the-project.md">Local Setup Guide</a>
</p>

> **Project status:** working multi-service prototype (commit `366a9fe` plus working-tree additions). Auth, async email notifications, MongoDB projects, dynamic sandbox Pods with Redis 20-minute TTL cleanup, live preview + HMR, AI SSE streaming, S3 sync, and the React IDE are implemented. Missing today: frontend Google login UI, Socket.IO/PTY terminal backend, `frontend` containerization, and automated tests.

---

## System Architecture

![Lovable Platform — System Architecture](docs/assets/architecture.svg)

Every external request enters through **NGINX Ingress** (`k8s/ingress.yml`, port `80`). Five static microservices run permanently as Kubernetes Deployments, while user workspaces run as dynamic bare Pods (`sandbox-pod-{sandboxId}`) spawned at runtime by `sandbox/server` using `resource-manager` RBAC.

| Layer | Component | Port | Responsibility |
|---|---|---|---|
| **Client** | `frontend` | `5173` *(host)* | React 19 + Vite 8 browser IDE (`SplashScreen`, `FileExplorer`, `FileViewer`, `PreviewFrame`, `AiChat`, `Terminal`) |
| **Static** | `auth` | `80 → 3000` | Google OAuth 2.0 login (Passport), MongoDB `User` store, JWT cookie (`token`), RabbitMQ publisher |
| **Static** | `notification` | `80 → 4000` | Internal RabbitMQ consumer sending login alert emails via Nodemailer (Gmail OAuth 2.0) |
| **Static** | `sandbox/server` | `80 → 3000` | JWT-protected Project CRUD, K8s API control plane, Redis TTL creation & expiry cleanup subscriber |
| **Static** | `sandbox/router` | `80 → 3000` | Wildcard proxy for `*.preview.localhost` & `*.agent.localhost` (HTTP + `httpxy` WS) + Redis TTL refresh |
| **Static** | `ai-orchestration` | `80 → 3000` | LangGraph ReAct agent (`2` replicas), Groq primary + Gemini fallback, `@babel/parser` gate, SSE streaming |
| **Dynamic** | `sandbox/template` | `80 → 5173` | Init container seeder + live Vite 8 dev server with `allowedHosts`, `hmr`, and 300 ms polling |
| **Dynamic** | `sandbox/agent` | `3000 → 3000` | Express 5 REST API (`/list-files`, `/read-files`, `/update-files`, `/create-files`) with lexical path guard |
| **Dynamic** | `sandbox/sync-agent` | *None* | `chokidar` + AWS SDK v3 sidecar restoring and backing up `/workspace` under `{PROJECT_ID}/` |

---

## Inside a Dynamic Sandbox Pod

![Anatomy of a Dynamic Sandbox Pod](docs/assets/sandbox-pod.svg)

Each session creates one `sandbox-pod-{sandboxId}` and one `sandbox-service-{sandboxId}`:

1. **Boot phase (`init-container`):** Runs the `template` image first and copies pre-installed starter files (including `node_modules`) into the empty shared volume (`cp -r /workspace/. /seed/`).
2. **Runtime phase:** `template`, `agent`, and `sync-agent` start concurrently with the exact same `emptyDir` volume mounted at `/workspace`.
3. **Persistence vs ephemerality:** `sandboxId` (UUID v7) changes every session and dies after 20 idle minutes in Redis; `PROJECT_ID` (MongoDB `_id`) stays constant so `sync-agent` restores saved code from S3 on reopen.

---

## AI Code Generation & Live Reload Pipeline

![AI Code Generation & Live Reload Pipeline](docs/assets/request-lifecycle.svg)

When a prompt is sent from `AiChat.jsx`, `ai-orchestration` streams live progress lines over Server-Sent Events (SSE), calls `list_files` / `read_files` / `create_files` / `update_files` through LangGraph, validates every JS/JSX/TS/TSX/JSON file with `@babel/parser` before touching the sandbox, and writes directly to `sandbox-service-{sandboxId}:3000`. Vite picks up changes via polling and pushes HMR updates over WebSocket, while `sync-agent` backs them up to S3.

---

## Implemented Capabilities

| Capability | Status | Notes |
|---|---|---|
| Google OAuth 2.0 + JWT cookie | Backend ready | No Sign-In button in `frontend` yet; visit `/api/auth/google` manually |
| Async login alert emails | Implemented | `auth` → RabbitMQ `auth_notification_queue` → `notification` → Gmail |
| Project list & create | Implemented | JWT-protected MongoDB `Project` collection (`GET`/`POST /api/sandbox/project`) |
| Dynamic Pod + Service provisioning | Implemented | `sandbox/server` spawns Pod + Service + Redis TTL concurrently |
| Idle sandbox auto-cleanup | Implemented | Redis `1200s` TTL keyspace expiry deletes Pod (`gracePeriodSeconds: 0`) & Service |
| Wildcard live preview & HMR | Implemented | `*.preview.localhost` routed through `sandbox/router` + `httpxy` |
| Workspace file explorer & viewer | Implemented | Read-only UI; refreshes file tree after AI edits |
| AI code generation (SSE) | Implemented | Groq primary, Gemini fallback, pre-write `@babel/parser` validation |
| AWS S3 backup & restore | Implemented | Syncs adds/changes under `{PROJECT_ID}/` (deletes not yet synced) |
| In-browser terminal | Unfinished | `frontend/Terminal.jsx` expects Socket.IO/PTY absent in `sandbox/agent` |
| Frontend Dockerfile / K8s / Ingress | Missing | Runs locally via `npm run dev` on `:5173` |
| Automated tests | Missing | Every `package.json` `test` script is a placeholder |

---

## Repository Structure

```text
Lovable/
├── skaffold.yaml                 # Local build (8 images) & deploy (12 manifests)
├── frontend/                     # React 19 + Vite 8 + Tailwind 4 + xterm.js IDE
├── auth/                         # Express 5 + Passport Google OAuth2 + JWT + amqplib
├── notification/                 # Express 5 + amqplib consumer + Nodemailer Gmail
├── ai-orchestration/             # Express 5 + LangChain/LangGraph + Babel parser + SSE
├── sandbox/
│   ├── server/                   # K8s control plane + Mongo Projects + Redis TTL cleaner
│   ├── router/                   # Wildcard HTTP (http-proxy-middleware) & WS (httpxy) proxy
│   ├── template/                 # Starter React + Vite app (:5173)
│   ├── agent/                    # Workspace filesystem REST API (:3000)
│   └── sync-agent/               # AWS S3 restore & chokidar upload sidecar
├── k8s/                          # Deployments, ClusterIP Services, Ingress, RBAC, Secrets
└── docs/
    ├── textbook.html             # Self-contained, mobile-friendly HTML docs (offline-ready)
    ├── README.md                 # Full textbook index & reading order
    ├── assets/                   # Architecture, Pod anatomy & pipeline SVG diagrams
    ├── 01-services/              # Deep-dive chapter per service & sandbox component
    ├── 02-modules/               # Cross-service feature modules
    ├── 03-project/               # Overview, architecture & end-to-end flows
    ├── 04-guides/                # Build order, runbook, Express/K8s YAML & routing
    ├── 05-defence/               # 28 viva Q&As, limitations & glossary
    └── print/                    # Build scripts & A4 print-ready PDFs
```

---

## Quick Start

### Prerequisites
- Node.js 20+ (22+ matches `sandbox/server`), Docker, `kubectl`, and **Skaffold**.
- Local Kubernetes cluster (Docker Desktop, Minikube, or Kind) with **NGINX Ingress Controller** on port `80`.
- Valid credentials inside `k8s/secrets.yml` (MongoDB, Redis, RabbitMQ, JWT, Google OAuth/Gmail, Groq/Gemini, AWS S3 — **never commit real secrets**).

### 1. Apply Secrets & Start Backend Microservices
```powershell
kubectl apply -f k8s/secrets.yml
skaffold dev
```
> **Image tag note:** `skaffold.yaml` tags images by SHA-256, while `sandbox/server/src/kubernetes/pod.js` requests untagged `template`, `agent`, and `sync-agent` (`:latest`). If dynamic Pods fail with `ErrImagePull`, build them directly:
> ```powershell
> docker build -t template sandbox/template
> docker build -t agent sandbox/agent
> docker build -t sync-agent sandbox/sync-agent
> ```

### 2. Start the Browser IDE
```powershell
cd frontend
npm install
npm run dev
```

### 3. Sign In & Launch a Sandbox
1. Open **`http://localhost/api/auth/google`** in your browser (required until a login button is added to `SplashScreen.jsx`).
2. After redirect to **`http://localhost:5173`**, enter a project name and click **Create New Project**.
3. If `PreviewFrame` initially shows `502`, wait a few seconds for the Pod's `init-container` and Vite server to start, then click refresh.

For full troubleshooting and exact expected outputs, see [docs/04-guides/run-the-project.md](docs/04-guides/run-the-project.md).

---

## API Quick Reference

| Service | Method & Path | Purpose |
|---|---|---|
| `auth` | `GET /api/auth/google` | Redirects to Google OAuth 2.0 consent screen |
| `auth` | `GET /api/auth/google/callback` | Upserts user, queues email alert, sets `token` cookie (`1h` JWT) |
| `sandbox/server` | `GET /api/sandbox/health` | Static health response |
| `sandbox/server` | `GET /api/sandbox/project` | Lists authenticated user's projects *(JWT required)* |
| `sandbox/server` | `POST /api/sandbox/project` | Creates a new project *(JWT required)* |
| `sandbox/server` | `POST /api/sandbox/start` | Provisions Pod, Service & 20-min Redis TTL *(JWT required)* |
| `ai-orchestration` | `POST /api/ai/invoke` | Streams SSE tool progress & AI summary (`{ message, projectId: sandboxId }`) |
| `sandbox/agent` | `GET /list-files` | Lists workspace files (excludes `node_modules`, `.git`, `dist`) |
| `sandbox/agent` | `GET /read-files?files=...` | Reads one or more UTF-8 workspace files |
| `sandbox/agent` | `PATCH /update-files` | Batch-updates/creates files (`{ updates: [{ file, content }] }`) |
| `sandbox/agent` | `POST /create-files` | Batch-creates/overwrites files (`{ files: [{ file, content }] }`) |

---

## Security & Known Limitations

Treat Lovable as an engineering prototype rather than a hardened multi-tenant platform. Key items tracked in [docs/05-defence/limitations.md](docs/05-defence/limitations.md):

- **Rotate & purge `k8s/secrets.yml`** from Git history (committed in `366a9fe` despite `.gitignore`).
- **Missing auth** on `POST /api/ai/invoke` and `sandbox/agent` (`*.agent.localhost`).
- **Global AWS IAM keys** injected into every sandbox Pod via `sync-agent` and no Kubernetes `NetworkPolicy` or per-user Pod quota.
- **Contract mismatches:** `ai-orchestration`'s `projectId` expects `sandboxId`; `auth` issues a `1h` JWT inside a `7d` cookie; `k8s/ingress.yml` CORS omits `PATCH`; `vite.config.js` hard-codes `ws://` port `80` HMR; `notification` acknowledges failed email sends.

---

## Documentation Suite

| Format | Location | Best For |
|---|---|---|
| **Single-file Web App** | [docs/textbook.html](docs/textbook.html) | Hosting on Netlify/Vercel/GitHub Pages or reading **offline on a phone** (search, dark mode, inline SVG diagrams) |
| **Print-Ready PDFs** | [docs/print/](docs/print/) | Five chapter PDFs + [lovable-complete-textbook.pdf](docs/print/lovable-complete-textbook.pdf) (`147` A4 pages) |
| **Markdown Textbook** | [docs/README.md](docs/README.md) | Reading inside GitHub or VS Code |
| **Legacy Field Guide** | [docs/index.html](docs/index.html) | Older `2026-12-24` snapshot preserved for history |
