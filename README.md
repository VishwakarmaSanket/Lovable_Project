# Lovable Project

> Kubernetes-backed development sandbox platform.

**[Read the full developer documentation](docs/index.html)** — architecture, quick start, service APIs, Kubernetes deployment, networking, security, and troubleshooting.

---

## Project purpose

This repository is an early-stage sandbox platform. The implemented path creates Kubernetes-backed development sandboxes, serves a React/Vite starter application, exposes a workspace agent, and routes preview/agent traffic through wildcard hosts.

## Components

| Component | Role | Documentation |
| --- | --- | --- |
| `sandbox/server` | Control-plane API; creates dynamic Pods and Services | [sandbox/server/SERVICE_DOCUMENTATION.md](sandbox/server/SERVICE_DOCUMENTATION.md) |
| `sandbox/router` | Host-based reverse proxy | [sandbox/router/SERVICE_DOCUMENTATION.md](sandbox/router/SERVICE_DOCUMENTATION.md) |
| `sandbox/agent` | Shared-workspace inspection API | [sandbox/agent/SERVICE_DOCUMENTATION.md](sandbox/agent/SERVICE_DOCUMENTATION.md) |
| `sandbox/template` | React/Vite starter | [sandbox/template/SERVICE_DOCUMENTATION.md](sandbox/template/SERVICE_DOCUMENTATION.md) |
| `k8s` | Deployments, Services, Ingress, and RBAC | [k8s/SERVICE_DOCUMENTATION.md](k8s/SERVICE_DOCUMENTATION.md) |
| `auth` | Reserved, empty | [auth/SERVICE_DOCUMENTATION.md](auth/SERVICE_DOCUMENTATION.md) |
| `notification` | Reserved, empty | [notification/SERVICE_DOCUMENTATION.md](notification/SERVICE_DOCUMENTATION.md) |
| `ai-orchestration` | Reserved, empty | [ai-orchestration/SERVICE_DOCUMENTATION.md](ai-orchestration/SERVICE_DOCUMENTATION.md) |

## End-to-end architecture

```text
Client -> Ingress -> sandbox/server
                     |
                     +-> Pod sandbox-pod-{id}
                     |    + init: seed shared workspace
                     |    + template: Vite :5173
                     |    + agent: Express :3000
                     |
                     +-> Service sandbox-service-{id}
                          + port 80 -> Vite 5173
                          + port 3000 -> agent 3000

Browser -> Ingress -> router-service -> router
  *.preview.localhost -> sandbox-service-{id}:80
  *.agent.localhost   -> sandbox-service-{id}:3000
```

## Main flows

### Create a sandbox

1. Client calls `POST /api/sandbox/start`.
2. Server generates UUID v7.
3. Server submits a Pod and Service to Kubernetes concurrently.
4. Init container copies template files into `emptyDir`.
5. Template and agent containers start using the shared volume.
6. Server returns the ID and preview URL.

### Use the preview

1. Browser requests `{id}.preview.localhost`.
2. Ingress sends it to the router.
3. Router extracts the ID from `req.headers.host`.
4. Router proxies to the dynamic Service port `80`.
5. Kubernetes routes to Vite on `5173`.

### Use the agent

1. Client requests `{id}.agent.localhost`.
2. Ingress sends it to the router.
3. Router proxies to the dynamic Service port `3000`.
4. Kubernetes routes to the agent.
5. Agent serves status, listing, read, update, and create file endpoints.

## Endpoint inventory

| Component | Endpoint | Purpose |
| --- | --- | --- |
| Server | `GET /api/sandbox/health` | Control-plane liveness |
| Server | `POST /api/sandbox/start` | Create a sandbox |
| Router | `GET /api/status/healthz` | Router liveness |
| Router | `GET /api/status/readyz` | Router readiness response |
| Router | `ANY {id}.preview.localhost/*` | Preview proxy |
| Router | `ANY {id}.agent.localhost/*` | Agent proxy |
| Agent | `GET /` | Agent status |
| Agent | `GET /list-files` | Shared workspace listing |
| Agent | `GET /read-files?files=...` | Read one or more workspace files |
| Agent | `PATCH /update-files` | Update or create workspace files |
| Agent | `POST /create-files` | Create or overwrite workspace files |

Detailed input, output, exceptions, and step-by-step behavior are in each component document.

## Data entities and persistence

No application database, ORM, migrations, cache, or persistent repository exists. Runtime entities are Kubernetes resources:

| Entity | Role |
| --- | --- |
| UUID v7 `sandboxID` | Correlates names, labels, hostnames, and response data |
| Dynamic Pod | Runs init, template, and agent containers |
| Dynamic Service | Provides stable internal networking |
| `emptyDir` workspace | Ephemeral shared files for the Pod lifetime |

## Consumers, producers, and schedulers

Consumers include frontend/Postman clients, Ingress, router, Kubernetes, and the template/agent containers. Producers include HTTP/JSON responses, Morgan logs, Kubernetes manifests, Pod status, and Service endpoints.

No application scheduler, cron, queue worker, event consumer, or event producer is implemented. Kubernetes scheduling is infrastructure behavior.

## Deployment assumptions

- NGINX Ingress controller is installed.
- Wildcard local DNS/hosts resolution works for `*.preview.localhost` and `*.agent.localhost`.
- Dynamic images `template` and `agent` are available to cluster nodes.
- Control plane runs in namespace `default` and uses the `resource-manager` RBAC binding.
- Server/router/agent default to `3000`; Vite uses `5173`.

## Current limitations

1. Sandbox creation has no rollback if Pod and Service creation partially succeeds.
2. A successful creation response does not mean the Pod is ready.
3. No sandbox deletion or cleanup flow exists.
4. Router proxy caches are not evicted.
5. No authentication, authorization, rate limiting, or custom error schema is implemented.
6. `auth`, `notification`, and `ai-orchestration` are placeholders with no runtime code.
