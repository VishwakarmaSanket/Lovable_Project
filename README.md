# Lovable

**An AI-assisted, Kubernetes-backed cloud coding sandbox.**

Spin up an isolated React + Vite workspace in its own Kubernetes Pod, chat with an AI frontend engineer that inspects and syntax-checks files before writing, preview changes live with Hot Module Replacement (HMR), and persist code across ephemeral Pod restarts via AWS S3.

<p align="center">
  <a href="#system-architecture">Architecture</a>
  &nbsp;&middot;&nbsp;
  <a href="#inside-a-dynamic-sandbox-pod">Sandbox Pod</a>
  &nbsp;&middot;&nbsp;
  <a href="#ai-code-generation--live-reload-pipeline">AI Pipeline</a>
  &nbsp;&middot;&nbsp;
  <a href="#quick-start">Quick Start</a>
  &nbsp;&middot;&nbsp;
  <a href="#api-quick-reference">API Reference</a>
  &nbsp;&middot;&nbsp;
  <a href="#security--known-limitations">Limitations</a>
</p>

> **Project status:** working multi-service prototype. Auth, async email notifications, MongoDB projects, dynamic sandbox Pods with Redis 20-minute TTL cleanup, live preview + HMR, AI SSE streaming, S3 sync, and the React IDE are implemented. Pending: frontend Google login button, Socket.IO/PTY terminal backend, `frontend` containerization, and automated tests.

---

## System Architecture

![Lovable Platform — System Architecture](assets/architecture.svg)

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

![Anatomy of a Dynamic Sandbox Pod](assets/sandbox-pod.svg)

Each session creates one `sandbox-pod-{sandboxId}` and one `sandbox-service-{sandboxId}`:

1. **Boot phase (`init-container`):** Runs the `template` image first and copies pre-installed starter files (including `node_modules`) into the empty shared volume (`cp -r /workspace/. /seed/`).
2. **Runtime phase:** `template`, `agent`, and `sync-agent` start concurrently with the exact same `emptyDir` volume mounted at `/workspace`.
3. **Persistence vs ephemerality:** `sandboxId` (UUID v7) changes every session and is cleaned up after 20 idle minutes in Redis; `PROJECT_ID` (MongoDB `_id`) stays constant so `sync-agent` restores saved code from AWS S3 when you reopen the project.

---

## AI Code Generation & Live Reload Pipeline

![AI Code Generation & Live Reload Pipeline](assets/request-lifecycle.svg)

When a prompt is sent from `AiChat.jsx`:

1. `ai-orchestration` opens a **Server-Sent Events (SSE)** stream (`POST /api/ai/invoke`).
2. A LangGraph ReAct agent (`FrontendForge` prompt, `recursionLimit: 100`) calls Groq primary with Google Gemini fallback via `modelFallbackMiddleware`.
3. Every `create_files` / `update_files` call normalizes paths and validates JS/JSX/TS/TSX/JSON syntax with `@babel/parser` / `JSON.parse` — aborting the entire batch on syntax error so broken code never reaches Vite.
4. Valid batches are sent over internal ClusterIP DNS directly to `http://sandbox-service-{sandboxId}:3000`.
5. Vite detects changes via 300 ms polling and pushes HMR updates through `sandbox/router` (`httpxy`) to `PreviewFrame`, while `sync-agent` uploads changes to S3 and `FileExplorer` refreshes after SSE closes.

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
| Workspace file explorer & viewer | Implemented | Read-only code view; refreshes file tree after AI edits |
| AI code generation (SSE) | Implemented | Groq primary, Gemini fallback, pre-write `@babel/parser` validation |
| AWS S3 backup & restore | Implemented | Syncs adds/changes under `{PROJECT_ID}/` (deletes not yet synced) |
| In-browser terminal | Unfinished | `frontend/Terminal.jsx` expects Socket.IO/PTY absent in `sandbox/agent` |
| Frontend Dockerfile / K8s / Ingress | Missing | Runs locally via `npm run dev` on `:5173` |
| Automated tests | Missing | Every `package.json` `test` script is a placeholder |

---

## Repository Structure

```text
Lovable/
├── assets/                       # README architecture, Pod & pipeline SVG diagrams
├── skaffold.yaml                 # Local build (8 images) & deploy (12 manifests)
├── frontend/                     # React 19 + Vite 8 + Tailwind 4 + Lucide + xterm.js IDE
├── auth/                         # Express 5 + Passport Google OAuth2 + JWT + amqplib
├── notification/                 # Express 5 + amqplib consumer + Nodemailer Gmail
├── ai-orchestration/             # Express 5 + LangChain/LangGraph + Babel parser + SSE
├── sandbox/
│   ├── server/                   # K8s control plane + Mongo Projects + Redis TTL cleaner
│   ├── router/                   # Wildcard HTTP (http-proxy-middleware) & WS (httpxy) proxy
│   ├── template/                 # Starter React + Vite app (:5173)
│   ├── agent/                    # Workspace filesystem REST API (:3000)
│   └── sync-agent/               # AWS S3 restore & chokidar upload sidecar
└── k8s/                          # Deployments, ClusterIP Services, Ingress & RBAC
```

---

## Quick Start

### Prerequisites
- Node.js 20+ (`22+` matches `sandbox/server`), Docker, `kubectl`, and **Skaffold**.
- Local Kubernetes cluster (Docker Desktop, Minikube, or Kind) with **NGINX Ingress Controller** bound to port `80` (`127.0.0.1:80`).
- Local `k8s/secrets.yml` *(gitignored — never commit real values)* containing:
  - `database`: `AUTH`, `SANDBOX`, `REDIS_URL`, `RABBITMQ_URL` *(plus optional unused `AI`)*
  - `jwt`: `JWT_SECRET` *(shared by `auth` and `sandbox/server`)*
  - `google`: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `EMAIL_USER`
  - `ai-secret`: `GROQ_API_KEY`, `GROQ_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`
  - `aws`: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`

### 1. Apply Secrets & Start Backend Microservices
```powershell
kubectl apply -f k8s/secrets.yml
skaffold dev
```

> **Image tag note:** `skaffold.yaml` uses `tagPolicy.sha256: {}`, while `sandbox/server/src/kubernetes/pod.js` requests untagged `template`, `agent`, and `sync-agent` (`:latest`). If dynamic Pods fail with `ErrImagePull`, build them directly:
> ```powershell
> docker build -t template sandbox/template
> docker build -t agent sandbox/agent
> docker build -t sync-agent sandbox/sync-agent
> ```

### 2. Verify Static Pods
```powershell
kubectl get deployments,pods,services,ingress
```
Expect `ai-deployment` (`2/2`), `auth-deployment` (`1/1`), `notification-deployment` (`1/1`), `router-deployment` (`1/1`), `sandbox-deployment` (`1/1`), and `lovable-ingress` (`nginx`).

### 3. Start the Browser IDE
```powershell
cd frontend
npm install
npm run dev
```

### 4. Sign In & Launch a Sandbox
1. Open **`http://localhost/api/auth/google`** in your browser to sign in and receive the `token` cookie.
2. After redirect to **`http://localhost:5173`**, enter a project name and submit.
3. If `PreviewFrame` initially shows `502`, wait a few seconds for the Pod's `init-container` and Vite server to start, then click refresh.

### Common Errors

| Symptom | Cause | Fix |
|---|---|---|
| `CreateContainerConfigError` | Secrets not applied (commented out in `skaffold.yaml`) | Run `kubectl apply -f k8s/secrets.yml` |
| `ErrImagePull` on `sandbox-pod-{id}` | `pod.js` expects `:latest`, Skaffold tags `sha256` | Run `docker build -t template/agent/sync-agent ...` |
| `auth` / `notification` `CrashLoopBackOff` | Unreachable `RABBITMQ_URL` during top-level `await` | Verify `RABBITMQ_URL` in Secret `database` |
| `401` on project list/create | Missing or expired `token` cookie (`1h` JWT) | Visit `http://localhost/api/auth/google` |
| `Terminal` shows `Disconnected` | Socket.IO/PTY backend not implemented yet | Use `kubectl exec -it sandbox-pod-<id> -c sandbox-container -- sh` |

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

Treat Lovable as an engineering prototype, not a hardened multi-tenant platform:

- **Secrets hygiene:** Ensure `k8s/secrets.yml` is rotated and never present in pushed Git history (`.gitignore` only ignores untracked files).
- **Missing auth:** `POST /api/ai/invoke` and `sandbox/agent` (`*.agent.localhost`) do not enforce JWT/ownership checks yet.
- **Sandbox isolation:** Every sandbox Pod mounts shared `aws` IAM credentials via `sync-agent` and lacks Kubernetes `NetworkPolicy` or per-user Pod quotas.
- **Known mismatches:** `ai-orchestration`'s `projectId` field expects `sandboxId`; `auth` issues a `1h` JWT inside a `7d` cookie; `k8s/ingress.yml` CORS omits `PATCH`; `sandbox/template/vite.config.js` hard-codes `ws://` port `80` HMR; `notification` swallows email errors and still ACKs messages; AI edits and WebSocket upgrades do not reset the 20-minute Redis TTL; `sandbox/agent` does not implement Socket.IO/PTY for `Terminal.jsx`.

---

## License

Prototype / educational codebase — add a `LICENSE` file before public redistribution.
