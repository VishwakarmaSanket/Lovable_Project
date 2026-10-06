# Sandbox Server Service

## Purpose

The sandbox server is the control-plane API. It creates a Kubernetes Pod and a Kubernetes ClusterIP Service for each requested sandbox. It does not store sandbox records in a database; Kubernetes is the runtime system of record.

## Runtime and files

| File | Responsibility |
| --- | --- |
| `server.js` | Imports the app, selects `PORT` or `3000`, and starts HTTP listening. |
| `src/app.js` | Registers Morgan, body parsers, health, and sandbox-start routes. |
| `src/kubernetes/config.js` | Loads Kubernetes configuration and creates a Core V1 API client. |
| `src/kubernetes/pod.js` | Builds and creates the per-sandbox Pod. |
| `src/kubernetes/service.js` | Builds and creates the per-sandbox Service. |
| `package.json` | Dependencies and development script. |
| `dockerfile` | Builds the Node.js service image. |

## Endpoints

### `GET /api/sandbox/health`

Purpose: process liveness check.

Input: no path parameters, query parameters, headers, or body are required or consumed.

Successful output: `200 OK`, JSON:

```json
{
  "message": "Main Sandbox API is healthy",
  "status": "ok"
}
```

Flow: the client request passes Morgan and body parsers, Express matches the route, the handler creates the static object, and Express serializes it as JSON. No Kubernetes, filesystem, database, or downstream call occurs.

Exceptions: the handler has no application exception. A different path/method returns the framework's `404`; transport failure occurs if the process is unavailable. There is no custom error schema.

### `POST /api/sandbox/start`

Purpose: create one isolated sandbox environment.

Input: no path or query parameters are used. No body is required and any body is ignored. No authentication headers are checked.

Successful output: `200 OK`, JSON:

```json
{
  "message": "Sandbox environment created successfully",
  "sandboxID": "<uuid-v7>",
  "previewUrl": "http://<uuid-v7>.preview.localhost"
}
```

Step-by-step backend flow:

1. Morgan and body-parsing middleware run.
2. The handler generates a UUID v7.
3. `createPod(sandboxID)` builds `sandbox-pod-{id}`.
4. The Pod defines `workspace-volume` as an `emptyDir` volume.
5. Its init container uses image `template` and runs `cp -r /workspace/. /seed/`.
6. The template container mounts the volume at `/workspace` and exposes Vite on `5173`.
7. The agent container uses image `agent`, mounts the same volume, and exposes HTTP on `3000`.
8. The Pod is submitted to namespace `default`.
9. `createService(sandboxID)` builds `sandbox-service-{id}`.
10. The Service selects `app: sandbox` and `sandboxID: {id}`.
11. Service port `80` targets `5173`; service port `3000` targets `3000`.
12. The Service is submitted to namespace `default`.
13. `Promise.all` waits for both Kubernetes API calls.
14. The handler returns the ID and preview URL. It does not wait for Pod readiness.

Exceptions and failure behavior:

- `KubeConfig.loadFromDefault()` can fail during startup if Kubernetes configuration is unavailable.
- Kubernetes can reject the Pod or Service because of RBAC, validation, quotas, unavailable images, or API/network errors.
- If either concurrent creation call rejects, Express 5 forwards the error to its default error handling.
- There is no custom error response and no rollback. One resource may remain if the other creation succeeds.

## Logical flows

### Startup

1. Node loads `server.js`.
2. Importing `app.js` creates the Express app and registers middleware/routes.
3. Importing `config.js` creates the Kubernetes Core V1 client.
4. The process listens on `PORT` or `3000`.

### Sandbox lifecycle after creation

1. Kubernetes schedules the Pod.
2. Init container seeds the shared volume from the template image.
3. Template and agent containers start.
4. Kubernetes adds the Pod as a Service endpoint when it is ready enough to receive traffic.
5. The router can then forward preview and agent requests using the generated Service name.

## Runtime entities and persistence

There are no database entities, ORM models, migrations, repositories, or transactions. The runtime entities are Kubernetes resources:

| Entity | Shape/identity | Role |
| --- | --- | --- |
| Sandbox ID | UUID v7 string | Correlates the Pod, Service, hostname, and response. |
| Pod | `sandbox-pod-{id}` with 1 init container and 2 app containers | Runs the template and agent. |
| Service | `sandbox-service-{id}` with ports `80` and `3000` | Stable internal network address. |
| Workspace volume | `emptyDir`, name `workspace-volume` | Ephemeral shared files. |

The volume is lost when the Pod is deleted. No cleanup endpoint or TTL exists.

## Consumers, producers, and schedulers

Consumers: frontend/Postman clients, Kubernetes, the router, and the template/agent containers.

Producers: UUIDs, Pod and Service manifests, HTTP responses, Morgan/startup logs, Pod status, and Service endpoints.

Schedulers/background work: no application scheduler, timer, queue worker, or event consumer exists. Kubernetes scheduling is infrastructure behavior, not an application job.

## Configuration and dependencies

| Setting | Current value |
| --- | --- |
| HTTP port | `PORT` or `3000` |
| Kubernetes namespace | Hard-coded `default` |
| Template image | Hard-coded `template` |
| Agent image | Hard-coded `agent` |
| Template port | `5173` |
| Agent port | `3000` |

There is no authentication, authorization, rate limiting, schema validation, custom error middleware, graceful shutdown, or automated test suite. The `npm test` script is a placeholder that exits with failure.
