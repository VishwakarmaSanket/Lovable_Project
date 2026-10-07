# Sandbox Subsystem

The sandbox subsystem creates isolated, Kubernetes-backed development environments.

| Component | Role | Documentation |
| --- | --- | --- |
| `server` | Creates per-sandbox Pods and Services | [server/SERVICE_DOCUMENTATION.md](server/SERVICE_DOCUMENTATION.md) |
| `router` | Routes preview and agent hostnames | [router/SERVICE_DOCUMENTATION.md](router/SERVICE_DOCUMENTATION.md) |
| `agent` | Reads and updates the shared workspace | [agent/SERVICE_DOCUMENTATION.md](agent/SERVICE_DOCUMENTATION.md) |
| `template` | React/Vite starter application | [template/SERVICE_DOCUMENTATION.md](template/SERVICE_DOCUMENTATION.md) |

## End-to-end flow

1. Client calls `POST /api/sandbox/start`.
2. Server generates a UUID v7.
3. Server creates a Pod and Service using that ID.
4. Init container copies template files into a shared `emptyDir` volume.
5. Template runs Vite on `5173`; agent runs Express on `3000`.
6. Dynamic Service exposes port `80` to Vite and `3000` to the agent.
7. Server returns `http://{id}.preview.localhost`.
8. Ingress sends preview and agent hostnames to the router.
9. Router forwards traffic to the corresponding dynamic Service.

The agent route set is `GET /`, `GET /list-files`, `GET /read-files`,
`PATCH /update-files`, and `POST /create-files`. File paths are workspace-
relative and are constrained to the shared workspace.

## Data and orchestration

There is no database, queue, application scheduler, or persistent sandbox record. Kubernetes owns the Pod and Service state. The `emptyDir` workspace is Pod-lifetime storage.

## Important limitations

- A successful start response means resource creation was accepted, not that the Pod is ready.
- Pod and Service creation can partially succeed because there is no rollback.
- No deletion or cleanup endpoint exists.
- Dynamic router proxy caches are not evicted.
