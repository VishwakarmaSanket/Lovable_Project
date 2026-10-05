# Main Sandbox Service Documentation

## 1. Purpose and scope

This document describes the complete implementation currently present in the `server` repository. The service is a small Node.js HTTP service built with Express. Its current responsibility is to expose a health-check endpoint for the main sandbox API.

The repository does **not** currently contain a domain service layer, database integration, authentication middleware, external integrations, queues, event consumers/producers, or scheduled jobs. Those absences are called out explicitly below so that this document reflects the running code rather than an assumed target architecture.

## 2. Service overview

### Runtime and dependencies

| Item | Current implementation |
| --- | --- |
| Runtime | Node.js using ECMAScript modules (`"type": "module"`) |
| HTTP framework | Express `^5.2.1` |
| HTTP request logging | Morgan `^1.12.1` |
| Development runner | Nodemon `^3.1.14` |
| Default port | `3000` |
| Configurable port | `process.env.PORT` |
| Transport | HTTP/JSON |
| Persistence | None |
| Authentication/authorization | None |
| API versioning | Path prefix `/api/sandbox`; no version number |
| Error handler | No custom error handler |
| Tests | No test suite configured; `npm test` is a placeholder |

### Startup sequence

1. Node starts `server.js`.
2. `server.js` imports the default Express application from `src/app.js`.
3. `src/app.js` creates an Express application.
4. Morgan is registered as the first middleware and logs requests in `dev` format.
5. JSON request parsing is enabled with `express.json()`.
6. URL-encoded request parsing is enabled with `express.urlencoded({ extended: true })`.
7. The health route is registered.
8. `server.js` selects `process.env.PORT` when set; otherwise it uses port `3000`.
9. The application begins listening and writes a startup message to standard output.

## 3. File-by-file inventory

### `server.js`

`server.js` is the process entry point.

```js
import app from "./src/app.js";

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Main Sandbox Server is running on port ${PORT}`);
});
```

Responsibilities:

- Imports the already-configured Express application.
- Resolves the listening port from the environment or defaults to `3000`.
- Starts the HTTP server.
- Logs successful startup.

It does not perform database initialization, dependency injection, shutdown handling, health dependency checks, or scheduler startup.

### `src/app.js`

`src/app.js` constructs and exports the Express application.

Middleware order is significant:

1. `morgan("dev")` logs each request.
2. `express.json()` parses JSON request bodies.
3. `express.urlencoded({ extended: true })` parses URL-encoded request bodies.
4. `GET /api/sandbox/health` handles the health check.

The module exports the app without starting a listener, which makes it suitable for importing into a test runner in the future.

### `package.json`

`package.json` defines the project as an ECMAScript-module Node package and declares the following commands:

| Command | Behavior |
| --- | --- |
| `npm run dev` | Starts `server.js` under Nodemon with legacy watch mode (`-L`) |
| `npm test` | Prints a placeholder message and exits successfully; no tests run |

### `dockerfile`

The repository includes a Docker build definition. Its presence indicates containerization is intended, but the application code itself has no container-specific runtime behavior. The container should provide a `PORT` value when a non-default listening port is required.

### Lock and ignore files

- `package-lock.json` locks the npm dependency graph.
- `.dockerignore` excludes files from the Docker build context according to its current rules.
- `.gitignore` excludes local/generated files according to its current rules.

## 4. Endpoints

### `GET /api/sandbox/health`

#### Purpose

Returns a lightweight liveness response indicating that the Express process is able to receive and handle HTTP requests.

This is a **process liveness** endpoint only. It does not check a database, cache, message broker, filesystem, downstream API, or any other dependency because none are configured in the service.

#### Request

| Part | Shape | Required | Notes |
| --- | --- | --- | --- |
| Method | `GET` | Yes | Fixed HTTP method |
| Path | `/api/sandbox/health` | Yes | Exact route |
| Path parameters | None | — | No dynamic segments |
| Query parameters | None used | No | Any query string is ignored by the handler |
| Headers | None required | No | No authentication or content negotiation is enforced |
| Body | None | No | A body, if sent, is not used by the handler |

#### Successful output

Status: `200 OK`

Content type: JSON (`application/json`)

```json
{
  "message": "☑️Main Sandbox API is healthy",
  "status": "ok"
}
```

The source currently contains an encoding/rendering issue in the displayed icon text in some terminals. The semantic fields are `message` and `status`; clients should use `status === "ok"` rather than parse the message string.

#### Exceptions and error behavior

The handler itself does not throw an application exception and does not access any fallible external dependency.

Possible framework/server-level outcomes include:

- `404 Not Found` for a different path or method, because no fallback route is registered.
- A framework-generated client error if malformed request-processing input causes a parser failure before route handling. This endpoint does not need a request body, so clients should omit it.
- A transport-level failure if the process is not running, is not reachable, or is listening on a different port.

There is no custom error response schema and no custom error middleware.

#### Step-by-step request flow

1. A client sends `GET /api/sandbox/health` to the host and port where `server.js` is listening.
2. Node accepts the TCP/HTTP request.
3. Morgan receives the request and records it in `dev` format after the response lifecycle completes.
4. Express runs `express.json()`. Because the endpoint does not require a body, there is normally nothing to parse.
5. Express runs `express.urlencoded({ extended: true })`. No URL-encoded body is required.
6. Express matches the `GET` method and `/api/sandbox/health` path.
7. The route handler creates an in-memory response object with `message` and `status`.
8. `res.status(200).json(...)` serializes that object as JSON and sends the response.
9. Morgan writes the request log, including the method, route/status information, and response timing.
10. No database read, cache lookup, authorization check, event publication, downstream call, or scheduler interaction occurs.

#### Example

```bash
curl -i http://localhost:3000/api/sandbox/health
```

## 5. Logical flows in the service layer

There is currently no separate service layer directory or service class. The only implemented business flow is the health-check route, and its logic is fully contained in the Express route handler.

### Health-check flow

```text
Client
  -> HTTP request
  -> Morgan request middleware
  -> JSON body parser
  -> URL-encoded body parser
  -> GET /api/sandbox/health route
  -> Construct static health payload
  -> HTTP 200 JSON response
  -> Morgan access log
```

Detailed behavior:

1. Accept the request at the HTTP server.
2. Apply request logging middleware.
3. Apply body-parsing middleware.
4. Match the route.
5. Return a static success payload.
6. Finish the response and log the request.

No branching business rules, validation rules, retries, transactions, state transitions, or compensating actions exist in the current implementation.

### Startup flow

1. Load the app module.
2. Construct the Express app and register middleware/routes.
3. Resolve the port.
4. Bind the HTTP listener.
5. Log that the server is running.

If binding fails, no application-level recovery or retry logic is defined; the Node process reports the underlying error according to the runtime/server behavior.

## 6. Database entities and persistence

### Current state

There are no database entities in this service.

- No ORM or database driver is listed in `package.json`.
- No schema, migration, model, repository, query, or connection-pool code is present.
- The health endpoint does not read or write persistent data.
- No entity identifiers, relationships, indexes, constraints, or transaction boundaries exist.

Consequently, there is no database entity shape or entity role to document for the current service. The health response is an ephemeral in-memory object and must not be treated as a persisted entity:

```ts
type HealthResponse = {
  message: string;
  status: "ok";
};
```

## 7. Consumers, producers, schedulers, and integrations

### Consumers

No message consumers, queue workers, webhook consumers, event subscribers, or inbound integration clients are implemented. The only inbound consumer is the HTTP client calling the health endpoint.

### Producers

No event producers, message publishers, outbound API clients, email senders, file writers, or notification producers are implemented. The service produces only an HTTP response and a request log line.

### Schedulers and background work

No cron library, timer, worker thread, job queue, or scheduled task is configured. All current work is synchronous and request-driven.

### External dependencies

The current runtime has no configured external service dependencies. Morgan writes logs through the process output stream; Express handles HTTP parsing and response generation in-process.

### Configuration

The only application configuration read by the code is:

| Variable | Default | Used by | Meaning |
| --- | --- | --- | --- |
| `PORT` | `3000` | `server.js` | TCP port for the HTTP listener |

No secrets, database URLs, broker URLs, feature flags, CORS settings, or environment-specific configuration are read.

## 8. Cross-cutting behavior and operational notes

### Logging

Morgan is enabled globally in `dev` format. Each request is logged, including the health request. The startup message is written by `server.js` when the listener callback fires.

### Parsing limits and validation

The code does not configure explicit body-size limits, schema validation, or request normalization. The health route does not consume request input, so clients should send no body.

### Security

No authentication, authorization, CORS, rate limiting, security headers, or request allow-listing is implemented in the repository. The endpoint is therefore suitable only for the deployment/network exposure intended by the surrounding environment.

### Availability semantics

The endpoint confirms that the Node/Express process can answer requests. It does not confirm readiness of any external dependency because there are no external dependencies wired into this codebase.

### Error handling

There is no application-wide error middleware, structured error schema, request ID propagation, or graceful shutdown handler. Unknown routes fall through to Express's default behavior.

## 9. Known implementation boundaries

The following are not currently implemented and should not be inferred from the service name or folder structure:

- Domain/business operations beyond health reporting.
- CRUD endpoints.
- Database persistence.
- Authentication or user identity.
- Authorization or role checks.
- Background processing.
- Event-driven workflows.
- Scheduled maintenance or polling.
- Health checks for dependencies.
- Automated tests.
- OpenAPI/Swagger documentation.

## 10. Quick reference

| Area | Implemented behavior |
| --- | --- |
| HTTP entry point | `server.js` |
| Express app | `src/app.js` |
| Endpoint count | One |
| Endpoint | `GET /api/sandbox/health` |
| Successful status | `200 OK` |
| Response fields | `message`, `status` |
| Persistence | None |
| Service-layer flows | Health response only |
| Consumers | HTTP clients |
| Producers | HTTP response and Morgan log output |
| Schedulers | None |
| Required environment variable | None; `PORT` is optional |
