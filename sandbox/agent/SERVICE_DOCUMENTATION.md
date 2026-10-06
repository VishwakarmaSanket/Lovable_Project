# Sandbox Agent Service

## Purpose

An Express sidecar inside each sandbox Pod. It inspects the shared `/workspace` directory.

## Endpoints

### `GET /`

No input is consumed. Returns `200`:

```json
{
  "message": "Hello, from sandbox agent !",
  "status": "success"
}
```

Flow: router forwards to Service port `3000`, Express matches `/`, creates the static object, and returns JSON. No filesystem or database access occurs.

### `GET /list-files`

No input is consumed. The handler calls `fs.promises.readdir("/workspace")` and returns `200`:

```json
{
  "message": "Elements in working directory : ",
  "elements": ["src", "package.json"]
}
```

`elements` contains direct directory entries and depends on the shared volume. If `/workspace` is missing or inaccessible, `readdir` rejects and Express default error handling is used; there is no custom error shape.

## Step-by-step workspace flow

1. Pod init container seeds the shared `emptyDir` volume.
2. Template and agent containers mount that volume at `/workspace`.
3. Client calls the agent hostname.
4. Router maps the request to Service port `3000`.
5. Agent reads or returns the requested information.

## Files and boundaries

| File | Role |
| --- | --- |
| `src/app.js` | Morgan and the two HTTP handlers |
| `server.js` | Starts port `3000` or `PORT` |
| `dockerfile` | Builds the image and creates `/workspace` |
| `package.json` | Express, Morgan, and Nodemon |

There is no database, persistent entity, scheduler, queue, authentication, authorization, mutation API, or agent-specific health endpoint.
