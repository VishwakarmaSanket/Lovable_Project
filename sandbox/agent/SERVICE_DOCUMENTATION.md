# Sandbox Agent Service

## Purpose

The agent is an Express sidecar in each sandbox Pod. It reads and modifies the
shared workspace mounted at `/workspace`. It listens on port `3000` by default;
the `WORKSPACE_DIR` environment variable can override the workspace path for
local testing.

## Endpoints

All file paths are relative to the workspace. Paths that escape the workspace
with `..` or an absolute path are rejected. The service does not authenticate
requests, so it must only be reachable through the intended sandbox routing
boundary.

### `GET /`

Returns `200` with the agent status:

```json
{
  "message": "Hello, from sandbox agent !",
  "status": "success"
}
```

### `GET /list-files`

Recursively lists file paths relative to the workspace. The directories
`node_modules`, `.git`, and `dist` are skipped.

```json
{
  "message": "Files listed successfully",
  "files": ["package.json", "src/App.jsx"]
}
```

Returns `500` with `{ "message": "...", "status": "error" }` when the
workspace cannot be read.

### `GET /read-files?files=<path>[,<path>...]`

Reads one or more UTF-8 files. The `files` query parameter is required and may
be comma-separated or repeated. Individual read failures are reported in the
`files` array while the request remains `200`; a missing parameter returns
`400`.

```json
{
  "message": "File contents",
  "files": [
    { "/package.json": "{...}" },
    { "src/App.jsx": "Error reading file: ..." }
  ]
}
```

### `PATCH /update-files`

Updates or creates files from a JSON body:

```json
{
  "updates": [
    { "file": "src/message.txt", "content": "hello" }
  ]
}
```

Returns `400` when `updates` is not an array. The `200` response contains a
per-file result; invalid paths or non-string content are reported for that
file.

### `POST /create-files`

Creates or overwrites files from a JSON body:

```json
{
  "files": [
    { "file": "src/new-file.txt", "content": "hello" }
  ]
}
```

Returns `400` when `files` is not an array. The `200` response contains a
per-file result, with parent directories created as needed.

## Runtime flow

1. The sandbox init container seeds the shared `emptyDir` volume.
2. Template and agent containers mount that volume at `/workspace`.
3. The router forwards `{sandboxID}.agent.localhost` to Service port `3000`.
4. The agent reads or writes the shared workspace and returns JSON.

## Files and boundaries

| File | Role |
| --- | --- |
| `src/app.js` | Express app, workspace routes, validation, and path safety |
| `server.js` | Starts port `3000` or `PORT` |
| `dockerfile` | Builds the image and creates `/workspace` |
| `package.json` | Express, Morgan, and Nodemon |

There is no database, persistent entity, scheduler, queue, authentication,
authorization, or agent-specific health endpoint.
