# Sandbox Router Service

## Purpose

An Express reverse proxy behind the Kubernetes Ingress. It uses `req.headers.host` to select a sandbox ID and route type.

## Endpoints

### `GET /api/status/healthz`

Returns `200` with `{ "status": "ok" }`. No input is consumed. The flow is Morgan logging, Express route matching, and a static JSON response. It does not check Kubernetes or downstream services.

### `GET /api/status/readyz`

Returns `200` with `{ "status": "ready" }`. No input is consumed. It is a static readiness response and does not validate downstream connectivity.

### Preview proxy: `ANY {sandboxID}.preview.localhost/*`

1. Ingress forwards the wildcard host to `router-service`.
2. Router splits `req.headers.host`; label 0 is the sandbox ID and label 1 must be `preview`.
3. Router creates or reuses a proxy middleware.
4. Proxy targets `http://sandbox-service-{sandboxID}` on Service port `80`.
5. Kubernetes forwards port `80` to Vite port `5173`.
6. The response returns through proxy and Ingress.

The URL path, query, headers, body, and WebSocket upgrade are forwarded by the proxy. Failures include malformed host, missing Service, no ready endpoints, DNS failure, and downstream connection failure.

### Agent proxy: `ANY {sandboxID}.agent.localhost/*`

1. Ingress forwards the wildcard host to `router-service`.
2. Router extracts the ID and requires label 1 to be `agent`.
3. Router creates/reuses the agent proxy.
4. Proxy targets `http://sandbox-service-{sandboxID}:3000`.
5. Service port `3000` forwards to the agent container.
6. Agent response returns through the router.

## Files and runtime

| File | Role |
| --- | --- |
| `src/app.js` | Health/readiness routes, host parsing, proxy caches, proxy creation |
| `server.js` | Starts port `3000` or `PORT` |
| `package.json` | Express, Morgan, proxy dependency, scripts |
| `dockerfile` | Router image definition |

No database entities, producers beyond responses/logs, consumers beyond HTTP clients/Ingress, or schedulers exist. Proxy middleware is cached indefinitely and unknown host formats have no explicit fallback response.
