# Lovable

**A Kubernetes-backed development sandbox platform.**

Lovable provisions an isolated development workspace for each sandbox, serves a React/Vite preview, and exposes a small HTTP agent that can inspect and modify the workspace files.

> **Project status:** early-stage prototype. Sandbox provisioning, preview routing, and workspace file APIs are implemented. Authentication, AI orchestration, notifications, sandbox deletion, and production-grade multi-tenant isolation are not implemented yet.

<div align="center">

[**Read the Engineering Field Guide →**](docs/index.html)

Architecture · Lifecycle · API Reference · Deployment · Operations

</div>

---

## Contents

- [What Lovable does](#what-lovable-does)
- [Architecture](#architecture)
- [Request lifecycle](#request-lifecycle)
- [Repository layout](#repository-layout)
- [Implemented capabilities](#implemented-capabilities)
- [Quick start](#quick-start)
- [HTTP API overview](#http-api-overview)
- [Runtime and configuration](#runtime-and-configuration)
- [Security and current limitations](#security-and-current-limitations)
- [Detailed documentation](#detailed-documentation)

## What Lovable does

A sandbox is represented by a Kubernetes Pod and a Kubernetes Service. The Pod contains three containers:

1. **Init container** — seeds a shared workspace from the template image.
2. **Template container** — runs the React/Vite development server on port `5173`.
3. **Agent container** — runs an Express API on port `3000` for listing, reading, updating, and creating workspace files.

The template and agent containers mount the same Pod-scoped `emptyDir` volume at `/workspace`. This lets file changes made through the agent become visible to the frontend development server.

Each sandbox receives a UUID v7 identifier. The identifier is used in the dynamic Kubernetes resource names and the sandbox hostnames.

## Architecture

```mermaid
flowchart TB
    Client["Browser / API client"] --> Ingress["NGINX Ingress"]
    Ingress --> Control["Sandbox control plane"]
    Ingress --> Router["Sandbox router"]
    Control --> K8s["Kubernetes API"]
    K8s --> Pod["sandbox-pod-{id}"]
    K8s --> Svc["sandbox-service-{id}"]
    subgraph SandboxPod["One sandbox Pod"]
      Init["Init container<br/>seed template files"]
      Template["Template container<br/>Vite :5173"]
      Agent["Agent container<br/>Express :3000"]
      Volume[("Shared emptyDir<br/>/workspace")]
      Init --> Volume
      Template <--> Volume
      Agent <--> Volume
    end
    Svc --> Template
    Svc --> Agent
    Router --> Svc
    Client -->|"*.preview.localhost"| Router
    Client -->|"*.agent.localhost"| Router
```

### Component responsibilities

| Component | Responsibility | Implementation |
|---|---|---|
| `sandbox/server` | Control plane; creates per-sandbox Pods and Services | Node.js, Express, Kubernetes client |
| `sandbox/router` | Routes wildcard preview and agent hosts to dynamic Services | Express, http-proxy-middleware |
| `sandbox/agent` | Workspace listing, reading and writing API | Express, Node.js filesystem API |
| `sandbox/template` | Starter frontend served in each sandbox | React, Vite |
| `k8s/` | Static Deployments, Services, Ingress and RBAC | Kubernetes manifests |

### Request routing

| Request | Ingress backend | Dynamic destination |
|---|---|---|
| `/api/sandbox/*` | `sandbox-service:80` | Control plane :3000 |
| `{id}.preview.localhost/*` | `router-service:80` | `sandbox-service-{id}:80` → Vite :5173 |
| `{id}.agent.localhost/*` | `router-service:80` | `sandbox-service-{id}:3000` → Agent :3000 |

## Request lifecycle

1. A client calls `POST /api/sandbox/start`.
2. The control plane generates a UUID v7 sandbox ID.
3. It submits a Pod and a ClusterIP Service to Kubernetes.
4. The Pod's init container copies the template files into the shared `emptyDir` volume.
5. The template and agent containers mount that volume at `/workspace`.
6. The Service exposes port `80 → 5173` and port `3000 → 3000`.
7. The control plane returns the sandbox ID and preview URL.
8. The router uses the requested hostname to select the matching dynamic Service and destination port.

**Important:** the start endpoint waits for the Pod and Service creation API calls, but does not wait for the Pod to become Ready. A successful response is not a readiness guarantee.

## Repository layout

```text
Lovable_Project/
├── README.md
├── docs/
│   └── index.html                 # Engineering Field Guide
├── ai-orchestration/              # Reserved placeholder
├── auth/                          # Reserved placeholder
├── notification/                  # Reserved placeholder
├── k8s/
│   ├── ingress.yml
│   ├── router-deployment.yml
│   ├── router-service.yml
│   ├── sandbox-deployment.yml
│   ├── sandbox-rbac.yml
│   ├── sandbox-service.yml
│   └── SERVICE_DOCUMENTATION.md
└── sandbox/
    ├── SERVICE_DOCUMENTATION.md
    ├── agent/
    │   ├── src/app.js
    │   └── SERVICE_DOCUMENTATION.md
    ├── router/
    │   ├── src/app.js
    │   └── SERVICE_DOCUMENTATION.md
    ├── server/
    │   ├── src/app.js
    │   ├── src/kubernetes/
    │   └── SERVICE_DOCUMENTATION.md
    └── template/
        ├── src/
        └── SERVICE_DOCUMENTATION.md
```

## Implemented capabilities

| Capability | Status | Notes |
|---|---|---|
| Create sandbox | Implemented | Creates one Pod and one Service |
| Seed starter workspace | Implemented | Init container copies template files into `emptyDir` |
| Preview frontend | Implemented | Vite exposed through wildcard preview hostname |
| Route to agent | Implemented | Wildcard agent hostname routes to port 3000 |
| List workspace files | Implemented | Skips `node_modules`, `.git`, and `dist` |
| Read workspace files | Implemented | UTF-8 file reads |
| Update workspace files | Implemented | Can create missing files and create parent directories |
| Create workspace files | Implemented | Uses `writeFile`; existing files are overwritten |
| Authentication / authorization | Not implemented | No caller identity or sandbox ownership checks |
| Sandbox deletion / TTL cleanup | Not implemented | No cleanup lifecycle |
| AI orchestration / notifications | Not implemented | Directories are placeholders |

## Quick start

### Prerequisites

- Git and Node.js.
- Docker or another OCI image builder.
- A Kubernetes cluster and a working `kubectl` context.
- NGINX Ingress Controller.
- Local DNS or hosts configuration for `*.preview.localhost` and `*.agent.localhost`.
- The required service images available to the cluster.

### Clone

```bash
git clone https://github.com/VishwakarmaSanket/Lovable_Project.git
cd Lovable_Project
```

### Install and run a service locally

Each Node service is independently packaged. Install dependencies from the service directory you want to work on.

For example, the control plane:

```bash
cd sandbox/server
npm ci
npm run dev
```

Repeat from `sandbox/router` or `sandbox/agent` when developing those services. The template has its own Vite scripts.

> Running the control-plane process locally does not by itself provide a working sandbox. It must be able to reach a Kubernetes API, and the required images, Ingress and wildcard hostnames must be configured.

### Build and make images available

The static Kubernetes manifests reference `sandbox:latest` and `router`. Dynamically created sandbox Pods reference `template` and `agent`. Build these images and make them available to cluster nodes using the image registry or local-cluster workflow for your environment.

The repository does not currently define one universal image-publishing pipeline.

### Apply the static Kubernetes resources

From the repository root:

```bash
kubectl apply -f k8s/sandbox-rbac.yml
kubectl apply -f k8s/sandbox-deployment.yml
kubectl apply -f k8s/sandbox-service.yml
kubectl apply -f k8s/router-deployment.yml
kubectl apply -f k8s/router-service.yml
kubectl apply -f k8s/ingress.yml
```

Check the platform resources:

```bash
kubectl get deployments,services,ingress
kubectl get pods -o wide
```

The exact image build commands, registry setup, cluster context and wildcard DNS configuration depend on the local environment. See the [deployment guide](docs/index.html#setup).

## HTTP API overview

### Control plane

Base path: `/api/sandbox`

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/sandbox/health` | Static process-health response |
| `POST` | `/api/sandbox/start` | Create a sandbox Pod and Service |

Example:

```bash
curl -X POST http://<ingress-host>/api/sandbox/start
```

Representative response:

```json
{
  "message": "Sandbox environment created successfully",
  "sandboxID": "<uuid-v7>",
  "previewUrl": "http://<uuid-v7>.preview.localhost"
}
```

### Workspace agent

Base host: `{sandboxID}.agent.localhost`

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/` | Agent status |
| `GET` | `/list-files` | List workspace files |
| `GET` | `/read-files?files=...` | Read one or more files |
| `PATCH` | `/update-files` | Update or create files from an `updates` array |
| `POST` | `/create-files` | Create or overwrite files from a `files` array |

Example file update:

```bash
curl -X PATCH "http://<sandbox-id>.agent.localhost/update-files" \
  -H "Content-Type: application/json" \
  -d '{
    "updates": [
      { "file": "src/message.txt", "content": "Hello from the agent" }
    ]
  }'
```

For full request and response behavior—including per-file errors and path rules—see the [workspace agent API guide](docs/index.html#apis) and [agent service notes](sandbox/agent/SERVICE_DOCUMENTATION.md).

### Router health

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/status/healthz` | Static liveness response |
| `GET` | `/api/status/readyz` | Static readiness response |

These handlers currently return static status and do not probe downstream sandbox Services.

## Runtime and configuration

| Setting | Current behavior |
|---|---|
| `PORT` | HTTP listener port; defaults to `3000` in service entrypoints |
| `WORKSPACE_DIR` | Agent workspace root; defaults to `/workspace` |
| Kubernetes namespace | Hard-coded to `default` for dynamic resources |
| Template image | Hard-coded to `template` |
| Agent image | Hard-coded to `agent` |
| Vite port | `5173` |
| Agent port | `3000` |

There is no centralized configuration module or root-level environment template in the current implementation. Do not commit cluster credentials or secret configuration to the repository.

## Security and current limitations

Lovable should currently be treated as a development prototype, not a production-ready multi-tenant execution platform.

- No authentication, authorization, or sandbox ownership checks.
- No request rate limiting, payload limits, per-user quotas, or sandbox limits.
- No sandbox deletion endpoint, TTL controller, or orphan cleanup.
- Pod and Service creation run concurrently; partial success is not rolled back.
- The start endpoint does not wait for Pod readiness.
- Router proxy cache entries are not evicted.
- Router Host-header validation is minimal.
- Workspace path validation is lexical and does not explicitly prevent symlink escapes.
- Workspace data is stored in `emptyDir` and is lost when the Pod is deleted.
- Automated test scripts are placeholders.
- `auth/`, `notification/`, and `ai-orchestration/` are reserved directories, not active services.

Before exposing the platform to untrusted users, add identity and authorization, network isolation, resource quotas, robust lifecycle cleanup, request limits, auditability, stronger filesystem confinement, and automated security/integration tests.

## Detailed documentation

The full documentation is organized as an engineering field guide with diagrams, lifecycle flows, endpoint contracts, operational commands and implementation caveats.

| Guide | Contents |
|---|---|
| [Engineering Field Guide](docs/index.html) | Start here: system model, architecture, lifecycle, APIs, setup, networking and operations |
| [Sandbox server](sandbox/server/SERVICE_DOCUMENTATION.md) | Control-plane routes and Kubernetes resource creation |
| [Router](sandbox/router/SERVICE_DOCUMENTATION.md) | Host parsing, proxy targets and health endpoints |
| [Workspace agent](sandbox/agent/SERVICE_DOCUMENTATION.md) | File API, path handling and response semantics |
| [Template](sandbox/template/SERVICE_DOCUMENTATION.md) | React/Vite starter runtime |
| [Kubernetes](k8s/SERVICE_DOCUMENTATION.md) | Manifests, Ingress and RBAC |

---

<p align="center">
  <sub>Lovable · Engineering documentation · Describes the repository's current implementation</sub>
</p>
