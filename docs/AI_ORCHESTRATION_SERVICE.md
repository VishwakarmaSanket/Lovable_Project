# AI Orchestration Service (`ai-orchestration`) — Handover & Defence Guide

> **Scope & Verification Note:** This document describes the actual code currently on disk in `ai-orchestration/` and its integration with `sandbox/` and `k8s/`. Any historical intent, earlier session discussions, or runtime incidents not captured in git commits or source code are explicitly marked **Inferred** or **Not verified**.

---

## 1. Overview

### What the service does
The **AI Orchestration Service** (`ai-orchestration`) is a Node.js + Express backend microservice that acts as the "AI coding brain" for the Lovable sandbox platform. You send it a natural-language instruction (for example, *"Build a dental clinic landing page"*) and a `projectId` (the sandbox UUID) via `POST /api/ai/invoke`. It runs an AI coding agent (**FrontendForge**) that inspects the files inside that sandbox, reads existing code, generates or updates React/Vite files, validates their syntax locally before writing, and streams progress updates plus a final summary back to the caller over **Server-Sent Events (SSE)**.

### The problem it solves
An LLM (Large Language Model) on its own can only output text—it cannot see what files currently exist in a user's project, cannot safely write files to a live Vite container, and can crash the live preview if it writes broken JavaScript/JSX syntax. Meanwhile, the sandbox container (`sandbox/agent`) only exposes low-level REST endpoints (`/list-files`, `/read-files`, `/update-files`, `/create-files`)—it has no AI logic.

`ai-orchestration` bridges that gap:
1. It wraps LLM reasoning in a **tool-calling loop** so the model explores the project before editing.
2. It translates tool calls into HTTP requests to the targeted sandbox's `sandbox/agent` sidecar.
3. It checks syntax with a JavaScript/TypeScript/JSON parser before sending code to the sandbox.
4. It adds **provider failover** (Groq primary, Gemini fallback) so one provider outage does not immediately fail the request.
5. It streams real-time step updates over SSE so the caller does not sit staring at a silent loading spinner.

### Where it sits in the project
Looking at the repository root (`README.md`, `k8s/`, `sandbox/`):

- `sandbox/server` creates a Kubernetes Pod (`sandbox-pod-{id}`) and Service (`sandbox-service-{id}`) for each project. Inside each Pod, a `template` container runs Vite (`:5173`) and an `agent` container (`sandbox/agent`) exposes file APIs (`:3000`) over a shared `/workspace` volume (`emptyDir`).
- `sandbox/router` routes `*.preview.localhost` to Vite (`:80 -> 5173`) and `*.agent.localhost` to `sandbox/agent` (`:3000`).
- `ai-orchestration` sits **beside** the sandbox subsystem as a consumer of `sandbox/agent`:
  - In **Kubernetes**, it talks directly to `http://sandbox-service-{projectId}:3000`.
  - In **local development**, it talks through `sandbox/router` via `http://{projectId}.agent.localhost` (or a custom `AGENT_BASE_URL`).
- **Important integration gap:** `ai-orchestration` currently has **no Dockerfile, no Kubernetes Deployment/Service YAML, and no Ingress route** in `k8s/ingress.yml`. Also, `ai-orchestration/SERVICE_DOCUMENTATION.md` is still an outdated placeholder from October 2026 saying the directory is empty. Right now, `ai-orchestration` runs locally on port `3000` (configured in `.env`).

### 1-Minute Spoken Explanation (for Viva / Interview)
> *"The AI Orchestration Service is the Express microservice that connects a user's natural-language prompt to a live React/Vite sandbox. When a client calls `POST /api/ai/invoke` with a prompt and a `projectId`, the route opens a Server-Sent Events stream and runs a LangChain ReAct agent backed by LangGraph. The agent uses Groq as the primary LLM with Gemini configured as automatic fallback middleware. Guided by a structured system prompt called FrontendForge, the agent calls four tools—`list_files`, `read_files`, `create_files`, and `update_files`—which normalize file paths, validate JavaScript/JSX/TypeScript/JSON syntax locally using `@babel/parser`, and send HTTP requests over Axios to the sandbox's `sandbox/agent` sidecar. Every tool step emits live progress events to the SSE stream, and once the agent stops calling tools—or hits a recursion limit of 100 steps—the route extracts the final assistant reply, streams it, and closes the connection."*

---

## 2. Tech Stack and Folder Structure

### Folder Structure
```text
ai-orchestration/
├── .env                          # Local model names, API keys, and PORT (gitignored)
├── package.json                  # ESM config and npm dependencies
├── package-lock.json             # Exact locked dependency tree
├── server.js                     # Process entrypoint: loads .env and starts HTTP server
├── SERVICE_DOCUMENTATION.md      # Stale Oct 2026 placeholder ("currently empty")
└── src/
    ├── app.js                    # Express app setup, logging, JSON parser, health & AI routes
    ├── routes/
    │   └── agent.routes.js       # POST /api/ai/invoke endpoint + SSE streaming + response extraction
    └── ai-agents/
        ├── code.agent.js         # LLM clients, fallback middleware, FrontendForge system prompt, createAgent()
        └── tools.js              # 4 LangChain tools + path normalization + Babel syntax check + Axios bridge
```

### Major Files — What, Why, and How

| File | What it does | Why it is needed | How it works |
| :--- | :--- | :--- | :--- |
| [`ai-orchestration/server.js`](file:///e:/Lovable/ai-orchestration/server.js) | Entrypoint that boots the HTTP server | Separates process startup/port binding from Express route wiring (`app.js`), making `app` testable/importable without binding a port | Imports `dotenv/config`, imports `app` from `./src/app.js`, and calls `app.listen(process.env.PORT \|\| 3000)` |
| [`ai-orchestration/src/app.js`](file:///e:/Lovable/ai-orchestration/src/app.js) | Configures Express middleware, health checks, and mounts `/api/ai` | Central HTTP application assembly | Registers `morgan("dev")`, `express.json()`, two health endpoints (`/api/ai-orchestration/healthz` and `/api/status/healthz`), and mounts `agentRouter` at `/api/ai` |
| [`ai-orchestration/src/routes/agent.routes.js`](file:///e:/Lovable/ai-orchestration/src/routes/agent.routes.js) | Implements `POST /api/ai/invoke` | Bridges HTTP requests to the LangChain/LangGraph agent and streams progress back | Validates `message` and `projectId`, sets SSE headers, invokes `agent.stream(..., { context, streamMode: "values" })`, emits final AI text via `extractFinalAssistantText()`, and handles errors |
| [`ai-orchestration/src/ai-agents/code.agent.js`](file:///e:/Lovable/ai-orchestration/src/ai-agents/code.agent.js) | Configures LLMs, fallback middleware, system prompt, and builds the agent | Encapsulates the AI model and behavior rules separately from HTTP transport | Instantiates `ChatGroq` and `ChatGoogleGenerativeAI`, attaches `modelFallbackMiddleware`, embeds the `FrontendForge` prompt, and calls `createAgent(...).withConfig({ recursionLimit: 100 })` |
| [`ai-orchestration/src/ai-agents/tools.js`](file:///e:/Lovable/ai-orchestration/src/ai-agents/tools.js) | Defines the 4 sandbox file tools and helpers | Gives the agent controlled, validated read/write access to the remote sandbox workspace | Uses LangChain `tool()` + `zod` schemas, resolves target sandbox URL (`getAgentBaseUrl`), normalizes paths, validates syntax with `@babel/parser`, calls `sandbox/agent` via `axios`, and writes SSE progress |
| [`ai-orchestration/package.json`](file:///e:/Lovable/ai-orchestration/package.json) | Declares ESM (`"type": "module"`) and packages | Manages runtime dependencies | Lists 11 dependencies; `scripts.test` is still an unimplemented placeholder (`exit 1`) |
| [`ai-orchestration/.env`](file:///e:/Lovable/ai-orchestration/.env) | Stores local runtime secrets & model IDs | Keeps API keys and model choices out of source code | Sets `MISTRAL_MODEL`, `GROQ_MODEL`, `GEMINI_MODEL`, API keys, and `PORT="3000"` |

### Dependencies (`package.json` & `package-lock.json`)

| Package | `package.json` range | Installed (`package-lock.json`) | What it does | Why it is needed |
| :--- | :--- | :--- | :--- | :--- |
| `express` | `^5.3.0` | `5.3.0` | HTTP web framework | Serves health routes and `POST /api/ai/invoke`; Express 5 natively forwards rejected `async` route errors |
| `morgan` | `^1.12.1` | `1.12.1` | HTTP request logger middleware | Logs incoming requests (`dev` format) to stdout for local debugging |
| `dotenv` | `^18.0.10` | `18.0.10` | Loads `.env` into `process.env` | Imported via `import "dotenv/config"` in both `server.js` and `code.agent.js` |
| `langchain` | `^1.6.14` | `1.6.14` | High-level agent & tool framework | Provides `createAgent`, `modelFallbackMiddleware`, and `tool()` |
| `@langchain/langgraph` | `^1.8.2` | `1.8.2` | Stateful graph execution engine | Powers `createAgent` under the hood (`StateGraph`, `streamMode: "values"`, `recursionLimit`) |
| `@langchain/groq` | `^1.3.4` | `1.3.4` | LangChain chat wrapper for Groq API | Runs the primary LLM (`ChatGroq`, configured with `openai/gpt-oss-120b` in `.env`) |
| `@langchain/google-genai` | `^2.3.12` | `2.3.12` | LangChain chat wrapper for Google Gemini | Runs the fallback (or standalone) LLM (`ChatGoogleGenerativeAI`, configured with `gemini-3.5-flash-lite` in `.env`) |
| `@langchain/mistralai` | `^1.2.2` | `1.2.2` | LangChain chat wrapper for Mistral AI | **Currently unused in source code** (leftover dependency; `.env` also has `MISTRAL_MODEL` and `MISTRAL_API_KEY`) |
| `axios` | `^1.23.0` | `1.23.0` | Promise-based HTTP client | Calls `sandbox/agent` REST endpoints with a 15-second timeout (`REQUEST_TIMEOUT_MS = 15000`) |
| `zod` | `^4.6.7` | `4.6.7` | Schema definition & validation library | Defines strict tool argument schemas (`z.object(...)`) so LangChain can generate JSON tool schemas for the LLM and validate tool inputs |
| `@babel/parser` | `^8.1.9` | `8.1.9` | JavaScript / JSX / TypeScript AST parser | Parses generated `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx` files before sending them to the sandbox so syntax errors are caught immediately |

---

## 3. Architecture

The service follows a layered **HTTP -> Agent Graph -> Tools -> Remote Sandbox** architecture.

### Components and Responsibilities

1. **HTTP Transport & Routing Layer (`server.js`, `src/app.js`, `src/routes/agent.routes.js`)**
   - Receives REST requests, logs them, parses JSON bodies, exposes Kubernetes-style health checks, validates inputs (`message`, `projectId`), and manages the SSE response lifecycle.
2. **LLM Provider & Fallback Layer (`src/ai-agents/code.agent.js`)**
   - Initializes `groqModel` (`ChatGroq`) and `geminiModel` (`ChatGoogleGenerativeAI`) from environment variables.
   - Picks `primaryModel = groqModel ?? geminiModel` and attaches `modelFallbackMiddleware(geminiModel)` when both keys exist.
3. **ReAct Agent Graph (`createAgent` in `code.agent.js`, powered by LangChain + LangGraph)**
   - Compiles a LangGraph `StateGraph` containing two main nodes: `model_request` (`AgentNode`) and `tools` (`ToolNode`).
   - Injects the `FrontendForge` `systemPrompt` and binds the 4 tool definitions to the model.
4. **Tool Belt & Guardrails (`src/ai-agents/tools.js`)**
   - Wraps the 4 remote workspace operations (`list_files`, `read_files`, `update_files`, `create_files`).
   - Enforces path normalization, pre-write syntax validation (`@babel/parser` / `JSON.parse`), request timeouts (`15000 ms`), dynamic sandbox URL resolution, and SSE progress reporting via `config.context.writer`.
5. **External Dependencies (outside `ai-orchestration`)**
   - **LLM APIs:** Groq cloud API and Google Gemini API.
   - **Sandbox Subsystem:** `sandbox/router` (`{projectId}.agent.localhost` in local dev) or Kubernetes Service (`sandbox-service-{projectId}:3000` in-cluster) forwarding to `sandbox/agent`, which mutates `/workspace` shared with Vite (`sandbox/template`).

```mermaid
flowchart LR
    Client["Client / Frontend / curl"] -->|"POST /api/ai/invoke\n{ message, projectId }"| Express["Express App\n(src/app.js)"]
    Express --> Route["Agent Route\n(src/routes/agent.routes.js)"]
    Route -->|"SSE: data: progress & final text"| Client

    Route -->|"agent.stream(messages,\n{ context: { projectId, writer }, streamMode: 'values' })"| Graph["LangGraph ReAct Agent\n(createAgent, recursionLimit: 100)"]

    subgraph AgentLoop["LangGraph StateGraph Loop"]
        ModelNode["model_request Node\n(AgentNode + FrontendForge prompt)"]
        Fallback["modelFallbackMiddleware\n(wrapModelCall)"]
        ToolsNode["tools Node\n(ToolNode)"]
        ModelNode -->|"AIMessage with tool_calls"| ToolsNode
        ToolsNode -->|"ToolMessage results"| ModelNode
    end

    Graph --> ModelNode
    ModelNode --- Fallback
    Fallback -->|"Primary"| Groq["ChatGroq\n(openai/gpt-oss-120b)"]
    Fallback -.->|"On error"| Gemini["ChatGoogleGenerativeAI\n(gemini-3.5-flash-lite)"]

    ToolsNode --> Tools["tools.js\nlistFiles / readFiles / updateFiles / createFiles"]
    Tools -->|"SSE writer()"| Route
    Tools -->|"validateFileSyntax()"| Babel["@babel/parser & JSON.parse"]
    Tools -->|"axios (15s timeout)"| Target{"getAgentBaseUrl()"}
    Target -->|"Local: {id}.agent.localhost"| Router["sandbox/router"]
    Target -->|"K8s: sandbox-service-{id}:3000"| SandboxAgent["sandbox/agent\n(/workspace)"]
    Router --> SandboxAgent
    SandboxAgent -->|"Writes files"| Workspace[("Shared /workspace\n(emptyDir)")]
    Workspace -->|"HMR reload"| Vite["sandbox/template\n(Vite :5173)"]
```

---

## 4. Request Flow (Happy Path & Failure Paths)

Let us trace a concrete request end-to-end:

**Incoming HTTP Request:**
```http
POST /api/ai/invoke HTTP/1.1
Content-Type: application/json

{
  "message": "Change the main heading in src/App.jsx to Hello Dental Care",
  "projectId": "0195f1a2-3b4c-7d8e-9f01-23456789abcd"
}
```

### Step-by-Step Happy Path Trace

1. **Express Middleware (`src/app.js`)**:
   - `morgan("dev")` starts timing the request.
   - `express.json()` parses the JSON body into `req.body`.
   - Express routes `/api/ai/invoke` to `agentRouter` in `src/routes/agent.routes.js`.

2. **Input Validation (`src/routes/agent.routes.js`)**:
   - Extracts `message` and `bodyProjectId` from `req.body ?? {}`.
   - Resolves `projectId = bodyProjectId || process.env.SANDBOX_ID`.
   - Checks that both `message` and `projectId` are non-empty strings after `.trim()`.

3. **SSE Stream Initialization (`src/routes/agent.routes.js`)**:
   - Sends HTTP `200` headers immediately:
     - `Content-Type: text/event-stream`
     - `Cache-Control: no-cache`
     - `Connection: keep-alive`
   - Creates `writeSseEvent(text)` which splits multi-line text, drops a trailing empty line if `lines.length > 1`, prefixes every line with `data: `, and writes `\n\n` to the socket.

4. **Starting the Agent Graph (`src/routes/agent.routes.js`)**:
   - Calls:
     ```js
     const stream = await agent.stream(
       { messages: [{ role: "user", content: message }] },
       { context: { projectId, writer: writeSseEvent }, streamMode: "values" },
     );
     ```
   - `streamMode: "values"` tells LangGraph to yield the full `state` object (`{ messages: [...] }`) after every graph step completes.
   - `context` is forwarded via LangGraph's `RunnableConfig` into `ToolNode`, so every tool receives `{ context: { projectId, writer } }` as its second argument (`config`).

5. **Cycle 1 — Model Decides to Explore (`model_request` node)**:
   - `AgentNode` prepends `FrontendForge` `systemPrompt` as a `SystemMessage`, appends `state.messages`, binds the 4 tools, and calls `primaryModel` (`groqModel`) inside `modelFallbackMiddleware`.
   - Following Rule 1 (*"`list_files` — Always your FIRST action"*), the LLM returns an `AIMessage` with `tool_calls: [{ name: "list_files", args: {}, id: "call_1" }]`.
   - Because `tool_calls` is non-empty, LangGraph's conditional edge routes to the `tools` node.

6. **Cycle 1 — Tool Execution (`tools` node -> `listFiles`)**:
   - `listFiles` calls `writer("Listing files in project directory...\n")` -> client immediately receives:
     ```text
     data: Listing files in project directory...

     ```
   - `getAgentBaseUrl(config)` resolves `http://0195f1a2-3b4c-7d8e-9f01-23456789abcd.agent.localhost` (locally) or `http://sandbox-service-0195f1a2-3b4c-7d8e-9f01-23456789abcd:3000` (in K8s).
   - `axios.get(`${baseUrl}/list-files`, { timeout: 15000 })` receives `{ files: ["index.html", "package.json", "src/App.jsx", ...] }`.
   - `writer("Files listed successfully. Files: ...")` emits another SSE event.
   - `listFiles` returns `JSON.stringify(files)`, which `ToolNode` wraps in a `ToolMessage` and appends to `state.messages`.
   - LangGraph routes back to `model_request`.

7. **Cycle 2 — Read Before Write (`model_request` -> `readFiles`)**:
   - LLM sees the file list and emits `tool_calls: [{ name: "read_files", args: { files: ["src/App.jsx"] }, id: "call_2" }]`.
   - `readFiles` normalizes `"src/App.jsx"`, emits `data: Reading files: src/App.jsx...`, calls `GET /read-files?files=src/App.jsx`, emits `data: Files read successfully.`, and returns `JSON.stringify(response.data)` as a `ToolMessage`.

8. **Cycle 3 — Syntax Check & Update (`model_request` -> `updateFiles`)**:
   - LLM generates the complete updated `src/App.jsx` and emits `tool_calls: [{ name: "update_files", args: { files: [{ file: "src/App.jsx", content: "..." }] }, id: "call_3" }]`.
   - `writeFilesBatch` normalizes `"src/App.jsx"`, runs `validateFileSyntax("src/App.jsx", content)` via `@babel/parser`, emits `data: Updating files: src/App.jsx...`, sends `PATCH /update-files` with `{ updates: [...] }`, emits `data: Files updating completed.`, and returns `JSON.stringify(response.data.results ?? response.data)`.

9. **Final Reasoning & Stream Termination (`model_request` -> `END`)**:
   - LLM sees the successful `ToolMessage` and produces a final `AIMessage` with summary text and **no `tool_calls`**.
   - LangGraph routes to `END` and `for await (const state of stream)` finishes with `lastState` holding the full message history.
   - `extractFinalAssistantText(lastState?.messages)` scans `lastState.messages` from the end, picks the last `ai`/`assistant` message with `!msg.tool_calls?.length`, writes it as the final SSE `data:` event, and calls `res.end()`.

### Sequence Diagram (Happy Path + Failure Paths)

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant R as agent.routes.js
    participant G as LangGraph (createAgent)
    participant M1 as Groq (Primary)
    participant M2 as Gemini (Fallback)
    participant T as tools.js
    participant SA as sandbox/agent

    C->>R: POST /api/ai/invoke { message, projectId }

    alt Missing/empty message or projectId
        R-->>C: 400 JSON { error: "..." }
    else Valid input
        R-->>C: 200 OK (Content-Type: text/event-stream)
        R->>G: agent.stream({ messages }, { context: { projectId, writer }, streamMode: "values" })

        G->>M1: model_request (SystemPrompt + messages + tool schemas)
        alt Groq fails (rate limit / error)
            M1--xG: Error
            G->>M2: modelFallbackMiddleware retries with Gemini
            M2-->>G: AIMessage (tool_calls: [list_files])
        else Groq succeeds
            M1-->>G: AIMessage (tool_calls: [list_files])
        end

        G->>T: tools node -> listFiles({}, config)
        T-->>C: SSE data: Listing files in project directory...
        T->>SA: GET /list-files (timeout 15s)
        SA-->>T: 200 { files: [...] }
        T-->>C: SSE data: Files listed successfully...
        T-->>G: ToolMessage (JSON file list)

        Note over G,SA: Agent repeats cycle for read_files -> update_files / create_files

        G->>M1: model_request (after read_files)
        M1-->>G: AIMessage (tool_calls: [update_files])
        G->>T: tools node -> updateFiles({ files }, config)
        T->>T: normalizeWorkspacePath() + validateFileSyntax()

        alt Syntax error in generated code
            T-->>C: SSE data: Syntax validation failed: ...
            T-->>G: ToolMessage { status: "error", errors: [...] }
            Note over G: LLM sees error and retries with fixed code
        else Syntax valid
            T-->>C: SSE data: Updating files: src/App.jsx...
            T->>SA: PATCH /update-files { updates }
            alt Network/HTTP error or 15s timeout
                SA--xT: Error / Timeout
                T-->>C: SSE data: Failed while updating files: ...
                T-->>G: ToolMessage { status: "error", action: "updating", message }
            else Sandbox HTTP 200
                SA-->>T: 200 { results: [...] }
                T-->>C: SSE data: Files updating completed.
                T-->>G: ToolMessage (JSON results)
            end
        end

        G->>M1: model_request (final check)
        M1-->>G: AIMessage (text summary, no tool_calls)
        G-->>R: Stream ends with lastState
        R->>R: extractFinalAssistantText(lastState.messages)
        R-->>C: SSE data: <final summary text>
        R-->>C: res.end()
    end
```

### Failure Paths Summary

| Failure scenario | Where it is caught | Response / Behavior |
| :--- | :--- | :--- |
| Empty or non-string `message` or `projectId` | `agent.routes.js` lines 26–36 | Returns HTTP `400` JSON `{ error: "..." }` before SSE starts. |
| Neither `GROQ_API_KEY` nor `GEMINI_API_KEY` set | `code.agent.js` lines 24–28 | Process fails immediately on startup (`throw new Error(...)`). |
| Primary LLM (`groqModel`) throws an error | `modelFallbackMiddleware` (`code.agent.js` line 32) | Transparently retries the exact `ModelRequest` against `geminiModel`. |
| Both LLMs fail, or `recursionLimit: 100` is exceeded | `agent.routes.js` `try/catch` (lines 72–82) | Because `res.headersSent` is already `true`, writes `data: Error invoking agent: ${error.message}\n\n` and ends the stream (`res.end()`). (If an error ever occurred before `res.writeHead`, returns `500` JSON.) |
| Generated JS/JSX/TS/TSX/JSON has invalid syntax | `validateFileSyntax` in `tools.js` lines 135–145 | Rejects the **entire batch** before calling `sandbox/agent`, writes `Syntax validation failed: ...` to SSE, and returns structured JSON error to the LLM so it can self-correct. |
| `sandbox/agent` unreachable, returns 4xx/5xx, or times out (>15s) | `try/catch` in `listFiles`, `readFiles`, `writeFilesBatch` (`tools.js`) | Emits failure message to SSE and returns `{ status: "error", action, message }` as a `ToolMessage` to the LLM (does not crash the Express server). |
| Client disconnects mid-stream | `agent.routes.js` line 52 & line 61 | `writeSseEvent` checks `if (res.writableEnded) return`, and the `for await` loop checks `if (res.writableEnded) break` on the next yielded state. |

---

## 5. The Agent (`code.agent.js`)

### Framework Used
The agent is built using **LangChain v1 (`langchain@^1.6.14`)** via `createAgent(...)`, which compiles down to a **LangGraph (`@langchain/langgraph@^1.8.2`)** `StateGraph` (`ReactAgent` in `node_modules/langchain/dist/agents/ReactAgent.js`).

Why does that matter?
- A plain LLM API call is single-shot: prompt in, text out.
- **ReAct (Reasoning + Acting)** turns the LLM into an iterative loop: the model reasons about what it knows, emits a structured tool call, waits for the tool output (`ToolMessage`), observes the result, and repeats until it decides the task is finished.
- **LangGraph** models that loop as a directed state graph with a shared `messages` channel and an explicit `recursionLimit` guard.

### The Agent Loop (Under the Hood)
In `langchain@1.6.14`, `createAgent` constructs a graph with two core nodes:
1. **`model_request` (`AgentNode`)**:
   - Builds the prompt array: `[SystemMessage(systemPrompt), ...state.messages]`.
   - Binds `[listFiles, readFiles, updateFiles, createFiles]` as callable tool schemas.
   - Invokes `modelFallbackMiddleware`'s `wrapModelCall` hook around the primary model (`groqModel`, or `geminiModel` if Groq key is absent).
   - Outputs an `AIMessage` appended to `state.messages`.
2. **Conditional Router**:
   - If the `AIMessage` contains `tool_calls`, routes to `tools`.
   - If the `AIMessage` has no `tool_calls`, routes to `END`.
3. **`tools` (`ToolNode`)**:
   - Executes each requested tool (passing `config` containing `context: { projectId, writer }`), wraps the returned string in a `ToolMessage`, appends it to `state.messages`, and routes back to `model_request`.

### Full System Instruction Explained Section by Section (`systemPrompt` in `code.agent.js`)

The `systemPrompt` defines the persona **FrontendForge** and spans 11 structured sections:

1. **Identity Header (line 35):** Establishes the role (*"expert AI frontend engineer"*), locks the runtime context (*"sandboxed project pre-initialized with a React + Vite (JavaScript) template"*), and names the exact 4 available tools so the model does not hallucinate tools like `run_command` or `delete_file`.
2. **`CORE IDENTITY` (lines 37–40):** Instructs the model to *ship code* via tools rather than explaining code in chat (*"Talk less, build more"*).
3. **`TOOLS — HOW TO USE THEM` + `Rules` (lines 42–60):**
   - Enforces `list_files` as the mandatory first call.
   - Enforces `read_files` on entry points (`src/App.jsx`, `src/main.jsx`, `src/index.css`, `vite.config.js`, `package.json`) and any file before modifying it.
   - Distinguishes `create_files` (new files) from `update_files` (full-content overwrites, noting partial diffs are not supported).
   - Operational rules: `list -> read -> reason -> write`; keep write batches small (2–4 files) to avoid output token truncation or bracket typos; fix syntax errors reported by tools immediately; use relative paths only; never delete files; summarize changes instead of pasting code in chat.
4. **`WORKFLOW — EVERY TASK FOLLOWS THIS LOOP` (lines 62–93):** Defines a 6-step execution methodology:
   - `STEP 1 — UNDERSTAND`: Extract domain, implicit UX needs, aesthetic tone, and ask at most one clarifying question if completely ambiguous (see Limitations regarding statelessness).
   - `STEP 2 — PLAN`: Mentally design component tree, styling, sections, and assets before calling tools.
   - `STEP 3 — EXPLORE`: `list_files` + `read_files`.
   - `STEP 4 — BUILD`: Batch writes in dependency order (globals/config -> shared components -> sections -> `src/App.jsx`).
   - `STEP 5 — POLISH`: Self-review responsiveness, typography/color consistency, wired interactions, and broken imports.
   - `STEP 6 — REPORT`: 3–6 line summary + changed files + 1–2 suggested next improvements.
5. **`QUALITY BAR — "POLISHED" IS THE MINIMUM` (lines 95–128):** Sets concrete engineering defaults:
   - **Layout & Spacing:** 4/8/16/24/32/48/64px scale, whitespace, ~1200px max container width.
   - **Typography:** Display + body font pairing, type scale, line-heights (`~1.5` body, `~1.1–1.25` headings), Google Fonts via `index.html` or CSS `@import`.
   - **Color:** CSS custom properties in `src/index.css` (`--bg`, `--surface`, `--text`, `--text-muted`, `--accent`, `--border`), WCAG AA contrast, single accent color.
   - **Responsiveness:** Mobile-first CSS, `clamp()`, breakpoints (~480 / ~768 / ~1024px).
   - **Interactivity & Motion:** Hover/focus states, 150–250ms transitions, `prefers-reduced-motion`.
   - **Accessibility:** Semantic tags (`<header>`, `<nav>`, `<main>`, `<section>`, `<footer>`, `<button>`), `alt` text, `aria-label` on icon buttons, visible focus rings.
6. **`STYLING — PICK ONE AND STAY CONSISTENT` (lines 130–139):** Defaults to plain CSS (`src/index.css` + co-located `.css` files or CSS Modules) because the Vite template (`sandbox/template/package.json`) only ships `react` and `react-dom`—no Tailwind. Instructs the agent not to assume Tailwind unless requested or verified in `package.json`, and to tell the user to run `npm install` if it adds a dependency.
7. **`COMPONENT ARCHITECTURE` (lines 141–148):** Enforces one component per PascalCase file, co-located CSS, thin `src/App.jsx`, and folder conventions (`src/components/`, `src/sections/`, `src/pages/`).
8. **`CONTENT` (lines 150–153):** Bans `"Lorem ipsum"` and requires domain-specific realistic copy.
9. **`WHEN THINGS GET COMPLEX` (lines 155–163):** Recommends breaking large multi-page builds into 4 phases and checking `package.json` before using external libraries.
10. **`WHAT NOT TO DO` (lines 165–172):** Hard guardrails against pasting long code in chat, asking chained clarifying questions, leaving Vite starter boilerplate in `src/App.jsx`, writing Node/backend code, or claiming unexecuted edits.
11. **`FINAL PRINCIPLE` (lines 174–177):** *"Build the thing the user would build if they were a senior frontend engineer with taste and one afternoon to spare."*

### How the Agent Chooses Tools
LangChain converts each tool's `name`, `description`, and Zod `schema` into the LLM provider's native function-calling specification (JSON Schema) and binds them to the model. On each `model_request` step, the LLM decides based on:
1. The conversation history (`messages` including prior `ToolMessage` outputs).
2. The `systemPrompt` rules (e.g., *"Always your FIRST action"* -> `list_files`, *"Read every file you intend to modify"* -> `read_files`).
3. Each tool's `description` and parameter `.describe(...)` hints.

### Memory / State
- **Within a single invocation:** State is held in memory by LangGraph (`{ messages: BaseMessage[] }`). `agent.stream(..., { streamMode: "values" })` yields the updated full state snapshot after each node completes.
- **Across HTTP requests:** There is **no memory**. No LangGraph checkpointer (`MemorySaver`, Postgres, Redis) and no `thread_id` are configured. Every `POST /api/ai/invoke` starts with a fresh single-element array: `[{ role: "user", content: message }]`. To remember past edits across requests, the agent relies solely on reading the current files from the sandbox via `list_files` and `read_files`.

### Stopping Conditions
An agent invocation stops when any of these four conditions occurs:
1. **Normal completion:** The LLM returns an `AIMessage` with no `tool_calls`. LangGraph routes to `END`, and `agent.routes.js` emits the text via `extractFinalAssistantText()`.
2. **Recursion limit reached:** `.withConfig({ recursionLimit: 100 })` caps total LangGraph supersteps at `100` (roughly 50 `model_request` + `tools` round-trips). Exceeding 100 throws a LangGraph recursion error, caught by `agent.routes.js` and streamed as an error event.
3. **Fatal runtime exception:** All configured LLMs fail (after `modelFallbackMiddleware` exhausts fallbacks) or an unexpected error escapes `agent.stream()`.
4. **Client connection closes:** Inside `for await (const state of stream)`, `if (res.writableEnded) break;` breaks the route loop once the next state snapshot arrives (though it does not pass an `AbortSignal` to cancel an in-flight LLM call immediately).

---

## 6. Tools (`src/ai-agents/tools.js`)

Before examining the four tools, note the **shared internal helpers** in `src/ai-agents/tools.js`:
- `REQUEST_TIMEOUT_MS = 15000`: 15-second timeout applied to every `axios` HTTP call to `sandbox/agent`.
- `getWriter(config)`: Returns `config?.context?.writer` or a no-op `() => {}` if called outside SSE context.
- `getAgentBaseUrl(config)`: Reads `projectId = config?.context?.projectId || process.env.SANDBOX_ID` (throws if missing), then selects the target URL in this precedence order:
  1. `process.env.AGENT_BASE_URL` (replacing `{projectId}` and stripping trailing `/`)
  2. `http://sandbox-service-${projectId}:3000` (if `process.env.KUBERNETES_SERVICE_HOST` is set)
  3. `http://${projectId}.agent.localhost` (default local routing via `sandbox/router`)
- `normalizeWorkspacePath(filePath)`: Trims whitespace, converts `\` to `/`, turns `"/workspace"` or `"/workspace/"` into `""`, and strips leading `"/workspace/"`, `"./"`, and `"/"`.
- `formatToolError(action, error)`: Extracts `error?.response?.data?.message || error?.message || "Unknown error"` and returns `JSON.stringify({ status: "error", action, message })`.
- `validateFileSyntax(filePath, content)`: Checks extension (`path.posix.extname`):
  - `.json` -> `JSON.parse(content)`
  - `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx` -> `@babel/parser`'s `parse(content, { sourceType: "unambiguous", plugins })` (`typescript` plugin for `.ts`/`.tsx`; `jsx` plugin for `.jsx`/`.tsx`/`.js`).
  - Any other extension (`.css`, `.html`, `.md`, etc.) -> returns `null` (skipped).
- `fileWriteSchema`: Shared Zod schema requiring `files` to be a non-empty array (`.min(1)`) of `{ file: z.string().min(1), content: z.string() }`.
- `writeFilesBatch(...)`: Shared write pipeline used by both `updateFiles` and `createFiles`.
- `sandboxTools`: Exported array `[listFiles, readFiles, updateFiles, createFiles]` (currently unused by `code.agent.js`, which imports the 4 named exports directly).

> **Origin Status Across All 4 Tools:** The underlying HTTP endpoints (`GET /list-files`, `GET /read-files`, `PATCH /update-files`, `POST /create-files`) already existed in `sandbox/agent/src/app.js` (committed in `3d345db`, `3f3dd9b`, and `62acd83` in Oct 2026). All files inside `ai-orchestration/src/` are currently **untracked** on disk with timestamps from Dec 24–25, 2026, and no prior session logs exist here. Therefore, whether a tool in `tools.js` was created in one pass or refined across earlier prompts is **Not verified** from git/session history. Where clues exist in code, they are noted below.

---

### Tool 1: `list_files` (`listFiles` in `src/ai-agents/tools.js`)

- **Purpose:** Discovers every non-ignored file path in the sandbox workspace so the agent never guesses filenames or folder layout.
- **Inputs:** `z.object({})` (no parameters). Runtime `config` provides `context.projectId` and `context.writer`.
- **Outputs:**
  - **Success:** JSON-encoded array of relative path strings returned by `sandbox/agent`, e.g. `'["index.html","package.json","src/App.jsx"]'`. Defaults to `'[]'` if `response.data.files` is missing.
  - **SSE side effects:** Emits `"Listing files in project directory...\n"` before the request, and `"Files listed successfully. Files: <comma-separated list>\n"` on success (or `"Failed to list files: <msg>\n"` on error).
  - **Error:** JSON string `'{"status":"error","action":"list_files","message":"..."}'`.
- **Internal logic:**
  1. Calls `writer("Listing files in project directory...\n")`.
  2. Resolves `baseUrl = getAgentBaseUrl(config)`.
  3. Sends `GET ${baseUrl}/list-files` with `timeout: 15000`.
  4. Extracts `response.data.files ?? []`, emits success SSE line, returns `JSON.stringify(files)`.
- **Dependencies:** `axios`, `zod`, `langchain` (`tool`), `getWriter`, `getAgentBaseUrl`, `formatToolError`, and `sandbox/agent`'s `GET /list-files` (which recursively walks `/workspace` skipping `node_modules`, `.git`, and `dist`).
- **Error handling:** Wrapped in `try/catch`; network errors, DNS failures, timeouts, or 4xx/5xx responses emit an SSE error line and return `formatToolError("list_files", error)` so the agent sees the failure rather than crashing the graph.
- **Example call:**
  - Agent tool call: `{ "name": "list_files", "args": {} }`
  - HTTP call: `GET http://0195f1a2....agent.localhost/list-files`
  - Tool return (`ToolMessage.content`): `'["eslint.config.js","index.html","package.json","src/App.css","src/App.jsx","src/index.css","src/main.jsx","vite.config.js"]'`
- **Origin status:** **Not verified** (wraps the existing Oct 2026 `GET /list-files` route in `sandbox/agent/src/app.js`; current `tools.js` file is untracked, timestamped Dec 24–25, 2026).

---

### Tool 2: `read_files` (`readFiles` in `src/ai-agents/tools.js`)

- **Purpose:** Fetches the UTF-8 contents of one or more workspace files in a single HTTP request so the agent can inspect code, styles, and dependencies before writing.
- **Inputs:**
  ```js
  z.object({
    files: z.array(z.string().min(1)).min(1)
  })
  ```
  - `files`: Non-empty array of workspace-relative file paths.
- **Outputs:**
  - **Success:** `JSON.stringify(response.data)` directly from `sandbox/agent`, e.g. `'{"message":"File contents","files":[{"/package.json":"{...}"}]}'`.
  - **SSE side effects:** Emits `"Reading files: <list>...\n"` before the call and `"Files read successfully.\n"` (or failure message) after.
  - **Error:** Either `{ status: "error", message: "No valid file paths were provided" }` (if all paths normalize to empty) or `formatToolError("read_files", error)`.
- **Internal logic:**
  1. Maps every path through `normalizeWorkspacePath` and drops empty strings.
  2. If `normalizedFiles.length === 0`, returns validation error JSON immediately.
  3. Emits SSE reading notice.
  4. Sends `GET ${baseUrl}/read-files` with Axios query parameter `{ params: { files: normalizedFiles.join(",") } }` and `timeout: 15000`.
  5. Emits `"Files read successfully.\n"` and returns `JSON.stringify(response.data)`.
- **Dependencies:** `axios`, `zod`, `langchain` (`tool`), `normalizeWorkspacePath`, `getAgentBaseUrl`, `getWriter`, `formatToolError`, and `sandbox/agent`'s `GET /read-files`.
- **Error handling:**
  - Guard against empty normalized path arrays.
  - Network/HTTP failures caught and returned via `formatToolError`.
  - **Subtle quirk:** In `sandbox/agent/src/app.js`, if one requested file does not exist while others succeed, `sandbox/agent` still returns HTTP `200` with an entry like `{ "missing.js": "Error reading file: ENOENT..." }` inside `response.data.files`. `readFiles` forwards that payload to the LLM, relying on the LLM to notice the per-file error string. Also, `sandbox/agent` returns keys like `"/src/App.jsx"` (because of `filePath.replace(WORKING_DIR, "")`).
- **Example call:**
  - Agent tool call: `{ "name": "read_files", "args": { "files": ["package.json", "/workspace/src/App.jsx"] } }`
  - Normalized query: `GET http://0195f1a2....agent.localhost/read-files?files=package.json,src/App.jsx`
  - Tool return (`ToolMessage.content`): `'{"message":"File contents","files":[{"/package.json":"{\\n  \\"name\\": \\"template\\",...}"},{"/src/App.jsx":"import { useState } from \'react\'..."}]}'`
- **Origin status:** **Not verified** (wraps the existing Oct 2026 `GET /read-files` route in `sandbox/agent`; includes `normalizeWorkspacePath` guard in untracked `tools.js`).

---

### Tool 3: `update_files` (`updateFiles` in `src/ai-agents/tools.js`)

- **Purpose:** Overwrites one or more existing files (or creates them if missing) in a single atomic-style batch, with pre-write syntax checking.
- **Inputs:** `fileWriteSchema`:
  ```js
  z.object({
    files: z.array(
      z.object({
        file: z.string().min(1),
        content: z.string(),
      })
    ).min(1),
  })
  ```
- **Outputs:**
  - **Success:** `JSON.stringify(response.data.results ?? response.data)`, e.g. `'[{"/workspace/src/App.jsx":"File updated successfully"}]'`.
  - **SSE side effects:** Either `"Syntax validation failed: ...\n"`, `"Updating files: ...\n"` + `"Files updating completed.\n"`, or `"Failed while updating files: ...\n"`.
  - **Error:** Structured JSON error string (empty files, syntax validation errors array, or `formatToolError("updating", error)`).
- **Internal logic (via shared `writeFilesBatch`):**
  1. Checks `files.length > 0`.
  2. Normalizes every `file` path via `normalizeWorkspacePath`.
  3. Runs `validateFileSyntax(file, content)` on **all** files in the batch.
  4. If any file fails syntax validation, writes to SSE and returns `{ status: "error", message: "Syntax validation failed; no files were written. Fix these syntax errors and retry.", errors: [...] }` **without making any HTTP call**.
  5. Emits `"Updating files: <names>...\n"`.
  6. Calls `PATCH ${baseUrl}/update-files` with body `{ updates: normalizedFiles }` and `timeout: 15000`.
  7. Emits `"Files updating completed.\n"` and returns `JSON.stringify(response.data.results ?? response.data)`.
- **Dependencies:** `writeFilesBatch`, `fileWriteSchema`, `normalizeWorkspacePath`, `validateFileSyntax` (`@babel/parser` + `node:path` + `JSON.parse`), `axios`, `getAgentBaseUrl`, `getWriter`, `formatToolError`, and `sandbox/agent`'s `PATCH /update-files`.
- **Error handling:**
  - Rejects whole batch on any JS/JSX/TS/TSX/JSON syntax error.
  - Catches HTTP/network/timeout errors via `formatToolError`.
  - **Subtle quirk:** Like `read-files`, `sandbox/agent`'s `PATCH /update-files` returns HTTP `200` even if an individual file failed (for example, path traversal `../bad.js`), putting `"Error updating file: ..."` inside `results`. `writeFilesBatch` still emits `"Files updating completed.\n"` to SSE and relies on the LLM reading the returned `results` array.
- **Example call:**
  - Agent tool call: `{ "name": "update_files", "args": { "files": [{ "file": "src/App.jsx", "content": "export default function App() { return <h1>Hi</h1>; }\n" }] } }`
  - HTTP call: `PATCH http://0195f1a2....agent.localhost/update-files` with `{ "updates": [{ "file": "src/App.jsx", "content": "..." }] }`
  - Tool return (`ToolMessage.content`): `'[{"/workspace/src/App.jsx":"File updated successfully"}]'`
- **Origin status:** **Not verified** (wraps Oct 2026 `PATCH /update-files` endpoint; shares `writeFilesBatch` + `validateFileSyntax` added in `tools.js`).

---

### Tool 4: `create_files` (`createFiles` in `src/ai-agents/tools.js`)

- **Purpose:** Creates one or more brand-new files (with automatic parent directory creation on the sandbox side) in a single batch, with pre-write syntax checking.
- **Inputs:** Uses the exact same `fileWriteSchema` as `update_files`:
  `{ files: [{ file: string (min 1), content: string }, ...] (min 1) }`.
- **Outputs:**
  - **Success:** `JSON.stringify(response.data.results ?? response.data)`, e.g. `'[{"/workspace/src/components/Hero.jsx":"File created successfully"}]'`.
  - **SSE side effects:** `"Syntax validation failed: ...\n"`, `"Creating files: ...\n"` + `"Files creating completed.\n"` (note the grammar `"Files creating completed."` from `${verb.toLowerCase()}`), or `"Failed while creating files: ...\n"`.
  - **Error:** Same structured JSON error formats as `update_files` (`action: "creating"`).
- **Internal logic:** Calls the exact same `writeFilesBatch` helper as `updateFiles`, differing only in:
  - `method: "post"` (vs `"patch"`)
  - `endpoint: "/create-files"` (vs `"/update-files"`)
  - `payloadKey: "files"` (vs `"updates"`)
  - `verb: "Creating"` (vs `"Updating"`)
- **Dependencies:** Identical to `update_files`, targeting `sandbox/agent`'s `POST /create-files` route.
- **Error handling:** Identical to `update_files`.
- **Example call:**
  - Agent tool call: `{ "name": "create_files", "args": { "files": [{ "file": "src/components/Hero.jsx", "content": "import './Hero.css';\nexport default function Hero() { return <section>Hero</section>; }\n" }, { "file": "src/components/Hero.css", "content": "section { padding: 48px 24px; }\n" }] } }`
  - HTTP call: `POST http://0195f1a2....agent.localhost/create-files` with `{ "files": [...] }`
  - Tool return (`ToolMessage.content`): `'[{"/workspace/src/components/Hero.jsx":"File created successfully"},{"/workspace/src/components/Hero.css":"File created successfully"}]'`
- **Origin status:** **Not verified** (wraps Oct 2026 `POST /create-files` endpoint; note that in `sandbox/agent/src/app.js`, both `POST /create-files` and `PATCH /update-files` perform `mkdir({ recursive: true })` + `writeFile(...)` identically, so keeping two separate tools in `tools.js` is primarily a semantic distinction for the LLM).

---

## 7. Implementation Journey

Because `ai-orchestration`'s source code is **untracked** in Git and there are no prior messages in this conversation session, the exact step-by-step history of prompts and edits made before this documentation request cannot be observed directly. Below is strictly what can be verified from Git history and file timestamps, separated from what is **Not verified**.

### Verified Chronology (from `git log` and filesystem timestamps)
1. **Oct 5–7, 2026 (Committed in Git — `6d00c7f` through `3b191e9`):**
   - Built `sandbox/server`, `sandbox/router`, `sandbox/template`, `sandbox/agent`, and `k8s/` manifests.
   - Commit `3f3dd9b` & `62acd83` implemented `GET /list-files`, `GET /read-files`, `PATCH /update-files`, `POST /create-files`, and `resolveWorkspacePath()` path-traversal safety in `sandbox/agent/src/app.js`.
   - Commit `3d345db` created `ai-orchestration/SERVICE_DOCUMENTATION.md` as an empty placeholder.
2. **Dec 24, 2026 ~18:20–18:26 (Untracked files created on disk):**
   - `ai-orchestration/package.json` & `package-lock.json` created (`18:20`).
   - `server.js`, `src/app.js`, `src/ai-agents/code.agent.js`, and `src/ai-agents/tools.js` created (`18:21–18:26`).
3. **Dec 25, 2026 ~11:08–12:07 (Untracked files created/updated on disk):**
   - `.env` created (`11:08`) and updated (`11:57`).
   - `src/routes/agent.routes.js` created (`11:17`) and updated (`12:02`).
   - `server.js` and `src/app.js` updated (`11:18`).
   - `package.json` / `package-lock.json` updated (`12:01`), `tools.js` updated (`12:02`), `code.agent.js` updated (`12:07`).
   - `sandbox/router/package.json` and `sandbox/router/src/app.js` also have uncommitted working-tree edits adding `httpxy` WebSocket proxy handling and host validation (`getSandboxInfo`).

### Clues About Iteration (**Inferred** from leftover artifacts)
- **Model migration clue:** `package.json` still lists `"@langchain/mistralai": "^1.2.2"` and `.env` still defines `MISTRAL_MODEL` and `MISTRAL_API_KEY`, even though `code.agent.js` no longer imports Mistral and uses `ChatGroq` + `ChatGoogleGenerativeAI`. This suggests Mistral was installed/tested earlier and later replaced or superseded (**Inferred**).
- **Env var naming clue:** `code.agent.js` line 26 throws `"set GROQ_API_KEY and/or GEMINI_API_KEY (or GOOGLE_API_KEY) in .env"`, even though only `process.env.GEMINI_API_KEY` is read on line 8 (**Inferred** that `GOOGLE_API_KEY` support was either planned or removed).
- **Unused export clue:** `tools.js` exports `sandboxTools` at line 290, while `code.agent.js` imports `{ createFiles, listFiles, readFiles, updateFiles }` individually.

### What Is **Not verified**
- The exact sequence of user prompts or intermediate drafts between Dec 24 (18:20) and Dec 25 (12:07).
- Which parts were written in one pass vs iterated on after runtime tests.

---

## 8. Problems and Fixes

> **Verification Note:** Because no prior conversation history or Git commit log exists for `ai-orchestration/src/`, specific runtime errors encountered while developing this service are **Not verified**. However, we can observe (a) one platform fix in the uncommitted `sandbox/router` Git diff, and (b) concrete failure modes that the defensive code in `ai-orchestration` specifically prevents (**Inferred from defensive code**).

### Observable Platform Change in Working Tree (`sandbox/router`)
- **Symptom / Change observed in `git diff sandbox/router`:** `sandbox/router/src/app.js` previously passed `ws: true` to `http-proxy-middleware` and split `req.headers.host` directly without validating it. In the working tree, `httpxy` (`createProxyServer`) was added with an explicit `server.on("upgrade", ...)` handler and `getSandboxInfo(host)` validation (returning `404` or destroying malformed upgrade sockets).
- **Root cause (**Inferred**):** `http-proxy-middleware` `ws: true` inside an Express `app.use` middleware is unreliable for WebSocket upgrade events (such as Vite's HMR WebSocket on `*.preview.localhost`), and missing `Host` checks could throw when `req.headers.host` is absent or malformed.
- **Alternative:** Routing WebSockets through NGINX Ingress directly or configuring `http-proxy-middleware` upgrade listeners manually.

### Defensive Fixes Visible in `ai-orchestration` (**Inferred from code**)

#### 1. LLM Sending `/workspace/...` or `./...` Paths
- **Symptom:** `read_files` / `update_files` could fail or create nested `/workspace/workspace/...` behavior if the LLM passes `/workspace/src/App.jsx` or `./src/App.jsx` instead of `src/App.jsx` (and `sandbox/agent`'s `resolveWorkspacePath` treats `/workspace/...` as an OS-absolute path!).
- **Root cause:** LLMs frequently hallucinate Unix container paths (`/workspace/...`) or `./` prefixes even when told to use relative paths.
- **How found in code:** `normalizeWorkspacePath()` in `tools.js` (lines 41–53).
- **Fix:** Normalizes `\` to `/`, turns `/workspace` into `""`, and strips leading `/workspace/`, `./`, and `/`.
- **Why this fix:** Solves path mismatches transparently on every call without wasting an LLM retry cycle.
- **Alternative:** Rejecting non-relative paths in Zod regex and forcing the LLM to retry.

#### 2. Broken JS/JSX/JSON Crashing Vite HMR
- **Symptom:** One missing bracket or stray token written by the LLM immediately triggers a full-screen Vite overlay error in the preview iframe.
- **Root cause:** LLMs occasionally produce truncated files or syntax mistakes in large JSX outputs.
- **How found in code:** `validateFileSyntax()` and batch pre-check in `writeFilesBatch()` (`tools.js` lines 69–145).
- **Fix:** Parses `.json` with `JSON.parse` and `.js/.jsx/.mjs/.cjs/.ts/.tsx` with `@babel/parser` **before** calling `sandbox/agent`. If any file fails, the entire batch is aborted and the line/column error is returned to the LLM.
- **Why this fix:** Prevents partial/broken writes from reaching `/workspace` and gives the LLM exact `file:line:column` feedback to self-heal in the next turn.
- **Alternative:** Writing files first and running `vite build` / `eslint` inside the sandbox (requires a shell execution tool, which does not exist yet).

#### 3. Single LLM Provider Rate Limits or Outages
- **Symptom:** Groq (or Gemini) rate limits (`429`), transient `5xx` errors, or model availability failures abort the whole generation.
- **Root cause:** Relying on a single hosted inference provider creates a single point of failure.
- **How found in code:** `code.agent.js` lines 10–33 (`groqModel`, `geminiModel`, `modelFallbackMiddleware(geminiModel)`).
- **Fix:** Uses Groq as primary and falls back automatically to Gemini on any model call error when both API keys are present.
- **Why this fix:** Zero custom retry boilerplate—LangChain middleware intercepts `wrapModelCall` cleanly.
- **Alternative:** `modelRetryMiddleware` (retries the same provider) or a multi-provider gateway like LiteLLM / OpenRouter.

#### 4. Different Sandbox URLs in Local Dev vs Kubernetes
- **Symptom:** `http://{projectId}.agent.localhost` works locally through `sandbox/router` + Ingress, but fails inside a Kubernetes Pod where `.localhost` resolves to the Pod itself instead of `sandbox-service-{projectId}`.
- **Root cause:** Local host-based routing vs Kubernetes cluster DNS (`sandbox-service-{id}:3000`).
- **How found in code:** `getAgentBaseUrl()` in `tools.js` (lines 14–36).
- **Fix:** Checks `AGENT_BASE_URL` override first, then `KUBERNETES_SERVICE_HOST` (auto-injected by Kubernetes) -> `http://sandbox-service-${projectId}:3000`, else defaults to `http://${projectId}.agent.localhost`.
- **Why this fix:** Zero code changes needed across local, Docker, and Kubernetes environments.
- **Alternative:** Always requiring an explicit `AGENT_BASE_URL` environment variable.

#### 5. Extracting Only the Final Answer From LangGraph State
- **Symptom:** In LangGraph `streamMode: "values"`, `state.messages` contains `HumanMessage`, intermediate `AIMessage`s *with `tool_calls`*, `ToolMessage`s, and finally the closing `AIMessage`. Blindly printing the last `AIMessage` could emit an empty tool-call turn or internal tool payload.
- **Root cause:** Multi-step ReAct states mix intermediate tool-planning AI messages with the final user-facing summary.
- **How found in code:** `extractFinalAssistantText()` in `agent.routes.js` (lines 9–20).
- **Fix:** Iterates backward over `messages` and returns the content of the last message whose role is `"ai"` or `"assistant"` **and** `!msg.tool_calls?.length`.
- **Why this fix:** Guarantees only the final human-readable summary is emitted at the end of the SSE stream.
- **Alternative:** Using `streamMode: "messages"` and filtering chunks by node/type.

#### 6. Multi-line SSE Payloads & Hanging Requests
- **Symptom:** Raw `\n` inside an SSE `data:` line breaks the SSE frame format (in SSE, `\n\n` ends an event), and a stalled sandbox Pod could hang Axios forever.
- **Root cause:** Standard HTTP/SSE framing rules and Axios's default `timeout: 0` (no timeout).
- **How found in code:** `writeSseEvent()` in `agent.routes.js` (lines 51–58) and `REQUEST_TIMEOUT_MS = 15000` in `tools.js` (line 7).
- **Fix:** Splits multi-line strings so every line gets its own `data: ` prefix; enforces a 15-second Axios timeout and `recursionLimit: 100`.
- **Why this fix:** Keeps SSE spec-compliant for multi-line markdown answers and bounds stuck network/agent runs.
- **Alternative:** JSON-encoding SSE payloads (`data: {"text": "..."}`) instead of raw line splitting.

---

## 9. Additions Beyond a Basic Setup

> **Verification Note:** Because the original pre-session prompt(s) that created `ai-orchestration` are **Not verified** in this session, we cannot state which features you explicitly asked for vs which were added proactively. Instead, this chapter lists every engineering addition present in the code beyond a minimal *"Express route + basic `createAgent` + 4 plain `axios` tools"*.

| Addition | Where it lives | Why it exists (**Inferred**) | How it works | What breaks without it | Really necessary? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Pre-write AST syntax validation** | `validateFileSyntax` in `tools.js` | Prevent broken JS/JSX/TS/JSON from reaching Vite | Parses files with `@babel/parser` / `JSON.parse` and aborts the batch on error | Broken LLM output overwrites working code and crashes preview HMR | **Yes** — high ROI guardrail |
| **2. Workspace path normalization** | `normalizeWorkspacePath` in `tools.js` | LLMs often emit `/workspace/...` or `./...` | Strips leading `/workspace/`, `./`, `/` and converts `\` | `sandbox/agent` fails with path errors or rejects `/workspace/...` | **Yes** — tiny function, prevents common LLM mistake |
| **3. Model fallback middleware** | `modelFallbackMiddleware(geminiModel)` in `code.agent.js` | Avoid total failure when Groq errors or rate-limits | Wraps `model_request` and retries with Gemini on exception | Single provider outage breaks `/api/ai/invoke` | **Recommended** (when two keys are configured) |
| **4. 3-tier `getAgentBaseUrl`** | `getAgentBaseUrl` in `tools.js` | Support local router, K8s DNS, and custom URLs | Checks `AGENT_BASE_URL` -> `KUBERNETES_SERVICE_HOST` -> `.agent.localhost` | Hardcoding one URL breaks either local dev or K8s deployment | **Yes** for multi-environment portability |
| **5. SSE progress streaming (`writer`)** | `agent.routes.js` + `tools.js` | Give live feedback during multi-step tool runs | Passes `writeSseEvent` via `config.context.writer`; tools emit status lines | Client waits silently for 10–60+ seconds with risk of HTTP gateway timeouts | **Yes**, though token streaming or structured JSON events would be cleaner |
| **6. `SANDBOX_ID` env fallback** | `agent.routes.js` line 24 & `tools.js` line 15 | Convenient local testing without repeating `projectId` | `bodyProjectId \|\| process.env.SANDBOX_ID` | Only affects convenience; without it, `projectId` must always be in body | **Optional** (nice for dev; risky if accidentally set in prod!) |
| **7. Dual health check routes** | `src/app.js` lines 10–20 | Match both service-specific and router-style K8s probes | Exposes `/api/ai-orchestration/healthz` and `/api/status/healthz` | Standardizing on one route is cleaner once K8s manifests exist | **No** — one canonical health endpoint is enough |
| **8. Shared `writeFilesBatch` + strict Zod** | `tools.js` lines 97–162 | Avoid duplicating validation, SSE logging, and Axios code | Parameterizes `method`, `endpoint`, `payloadKey`, `verb` | Duplicate code between `createFiles` and `updateFiles` | **Yes** — good DRY engineering |
| **9. `recursionLimit: 100` & `15s` timeout** | `code.agent.js` line 191, `tools.js` line 7 | Prevent infinite agent loops and hung sockets | Passes LangGraph `recursionLimit` and Axios `timeout` | Default LangGraph limit (25) may be too low for big apps; no Axios timeout risks hung requests | **Yes** |
| **10. Detailed 11-section `FrontendForge` prompt** | `code.agent.js` lines 34–178 | Push LLM away from generic Vite boilerplate toward polished UI | Structured rules for workflow, spacing, typography, CSS, accessibility | Generic or half-broken UI edits and skipped `read_files` calls | **Mostly yes**, though slightly long (adds prompt tokens every turn) |

---

## 10. Design Decisions and Trade-offs

| Decision | Chosen Approach | Alternative(s) | Pros | Cons / Cost |
| :--- | :--- | :--- | :--- | :--- |
| **Agent framework** | `langchain` `createAgent` (ReAct over LangGraph) | Custom `while` loop with Groq/Gemini SDKs, or manual `StateGraph` | Built-in tool binding, middleware (`modelFallbackMiddleware`), `recursionLimit`, and streaming | Framework abstraction hides details; extra dependencies; `createAgent` v1 API evolves quickly |
| **Primary + Fallback LLMs** | `ChatGroq` (`openai/gpt-oss-120b`) primary, `ChatGoogleGenerativeAI` (`gemini-3.5-flash-lite`) fallback | Single LLM provider, or OpenRouter / LiteLLM proxy | Fast inference on Groq + automatic resilience via Gemini | Different models have different tool-calling quality & prompt adherence; `temperature: 0.7` is relatively creative/non-deterministic for code |
| **File editing model** | Full-file overwrite (`update_files` / `create_files`) | Line-based diffs or search-and-replace patches | Simple for LLMs to generate without line-number misalignment; matches `sandbox/agent` API | Higher output token cost for large files; risk of accidentally dropping existing code if LLM truncates |
| **Streaming transport** | SSE (`text/event-stream`) emitting tool status lines + final text | Blocking JSON response, WebSockets, or token-by-token LLM streaming | Simple HTTP POST compatible; keeps connection alive during long loops; no WS server needed | Currently emits plain text strings instead of typed JSON events (harder for frontend UI to parse progress vs final answer) |
| **Syntax verification** | Local AST parsing (`@babel/parser` + `JSON.parse`) in `tools.js` | No validation, or running `npm run build` / `eslint` inside sandbox | Very fast (in-process), zero sandbox side effects, blocks broken JS/TS/JSON writes | Does **not** validate CSS/HTML, missing imports, undefined variables, or React runtime errors |
| **State & memory** | Stateless per HTTP request (fresh `messages` array each call) | LangGraph checkpointer (`MemorySaver` / Postgres) keyed by `thread_id` | Zero DB dependency, simple horizontal scaling, workspace files act as source of truth | No multi-turn chat memory; clarifying questions from the agent cannot be answered in a follow-up request |
| **Sandbox communication** | HTTP calls via `axios` to `sandbox/agent` sidecar | Direct Docker/K8s exec (`kubectl exec`) or shared filesystem mount | Clean security & Pod isolation; works both locally (router) and in K8s (`ClusterIP`) | Extra network hop; relies on `sandbox/agent` being healthy and reachable |
| **Request context passing** | LangGraph `config.context` (`{ projectId, writer }`) | Creating a new agent/tools instance per request with closures | Agent & tools are compiled **once** at module import time (reusable singleton) | Tools depend implicitly on `config.context`; harder to spot without reading `agent.routes.js` |

---

## 11. Limitations and Risks (Honest Assessment)

### Security Risks
1. **No authentication or authorization:** Anyone who can reach `POST /api/ai/invoke` can supply any `projectId` and overwrite files in that sandbox. `sandbox/agent` itself also has no auth.
2. **No rate limiting or CORS policy:** Vulnerable to abuse or unbounded LLM API spend if exposed publicly.
3. **Plaintext secrets in `.env` & Git status check:** `.env` holds live API keys. Even though root `.gitignore` lists `.env`, `git status` currently shows `ai-orchestration/.env` and `ai-orchestration/node_modules/` under untracked files—verify gitignore behavior carefully before any `git add`.
4. **Raw `error.message` sent over SSE:** `agent.routes.js` line 76 sends `Error invoking agent: ${error.message}` to the client, which can leak internal service hostnames, Axios URLs, or provider details.
5. **Path traversal reliance:** `normalizeWorkspacePath` in `tools.js` does not reject `..` segments itself; it relies entirely on `sandbox/agent`'s `resolveWorkspacePath` to block `..` escapes.

### Fragile, Incomplete, or Mismatched Logic
1. **Stateless API vs Clarifying Question prompt:** `systemPrompt` tells the agent *"ask ONE focused clarifying question"* when ambiguous, yet `/api/ai/invoke` has no `thread_id` or conversation history—a follow-up request forgets the question.
2. **Prompt mentions `npm install` without a shell tool:** `systemPrompt` tells the agent to add packages to `package.json` and tell the user to run `npm install`, because the agent has **no command-execution tool** and cannot verify builds (`vite build`) or install packages itself.
3. **Silent per-file failures in `sandbox/agent`:** `sandbox/agent`'s `PATCH /update-files`, `POST /create-files`, and `GET /read-files` return HTTP `200 OK` even when individual files fail (embedding `"Error updating file: ..."` inside the `results`/`files` array). `tools.js` still prints `"Files updating completed.\n"` to SSE and leaves it to the LLM to notice the error text.
4. **Unused/dead configuration & minor bugs:**
   - `@langchain/mistralai` in `package.json` and `MISTRAL_*` in `.env` are unused.
   - `sandboxTools` exported in `tools.js` is unused.
   - `code.agent.js` line 26 mentions `(or GOOGLE_API_KEY)`, which is never actually read (`GEMINI_API_KEY` only).
   - If `GROQ_API_KEY` is set without `GROQ_MODEL` (or `GEMINI_API_KEY` without `GEMINI_MODEL`), `model: undefined` is passed to the LangChain chat model constructor.
   - `package.json` lists `"main": "index.js"` (non-existent) and has no `"start"` script.
   - `ai-orchestration/SERVICE_DOCUMENTATION.md` is still the empty placeholder.
   - `create_files` SSE log prints `"Files creating completed."` (grammar typo from `verb.toLowerCase()`).
5. **No `AbortSignal` propagation on client disconnect:** Closing the browser/curl connection does not abort an active LLM request or Axios call; the loop only stops at the next yielded state.
6. **Comma edge case in `read_files`:** Sending `files.join(",")` as a query parameter would mis-split if any filename ever contained a comma.

### Cost, Latency, and Scaling
- **Cost:** Sending a ~1,200-word `systemPrompt` plus full file contents on every turn—up to `recursionLimit: 100` steps—can consume high token volumes. Built-in LangChain guardrails like `modelCallLimitMiddleware` or `toolCallLimitMiddleware` are not enabled.
- **Latency:** Multi-step `list -> read -> write` loops take multiple sequential LLM round-trips plus up to `15s` per Axios call. Because LLM tokens are not streamed, users wait for the entire final generation before seeing the summary.
- **Temperature `0.7`:** Higher randomness increases the chance of subtle code inconsistencies across retries compared to `0.0–0.2`.
- **Scaling & Deployment:** No `dockerfile`, no Kubernetes `Deployment`/`Service`, and no `/api/ai` route in `k8s/ingress.yml`. Long-lived SSE connections also tie up Node HTTP connections under load unless moved behind an async job queue or worker architecture.

### Untested Areas
- **Zero automated tests:** `npm test` runs `echo "Error: no test specified" && exit 1`.
- No unit tests for `normalizeWorkspacePath`, `validateFileSyntax`, `getAgentBaseUrl`, `extractFinalAssistantText`, or `writeSseEvent`.
- No integration tests verifying live Groq/Gemini fallback, SSE output framing, or end-to-end `sandbox/agent` mutations.

---

## 12. Defence Preparation (32 Likely Questions & Answers)

### Basic Concepts
1. **What is the AI Orchestration Service in one sentence?**
   - It is an Express microservice that runs a LangChain/LangGraph ReAct agent to inspect and edit files inside a targeted sandbox Pod via `sandbox/agent` HTTP APIs and streams progress back over SSE.
2. **Why can't the frontend just call Groq or Gemini directly?**
   - Exposing API keys in the browser is insecure, the LLM alone cannot read or write files inside the Kubernetes sandbox, and there would be no server-side syntax validation or provider fallback.
3. **What is the difference between `ai-orchestration` and `sandbox/agent`?**
   - `sandbox/agent` is a dumb file-system sidecar inside each sandbox Pod (`GET /list-files`, `GET /read-files`, `PATCH /update-files`, `POST /create-files`). `ai-orchestration` is the intelligent agent service that decides *which* files to read and *what* code to write.
4. **Why are `server.js` and `src/app.js` separate files?**
   - Keeping `app` free of `app.listen()` allows importing `app` in future integration tests (e.g., with Supertest) without binding a TCP port.
5. **What does `import "dotenv/config"` do, and why is it in both `server.js` and `code.agent.js`?**
   - It loads variables from `.env` into `process.env` immediately at module evaluation time. Placing it in `code.agent.js` ensures env vars are loaded even if `code.agent.js` is imported directly in a standalone script or test without going through `server.js`.
6. **What is Zod used for in `tools.js`?**
   - Zod defines the input parameter schema (`z.object(...)`) for each tool. LangChain converts that schema to JSON Schema so the LLM knows what arguments to generate, and validates incoming tool arguments before running the tool function.
7. **Why does `POST /api/ai/invoke` require both `message` and `projectId`?**
   - `message` tells the agent what to build; `projectId` identifies *which* sandbox Pod/router subdomain to read from and write to (with `SANDBOX_ID` as an optional env fallback).
8. **Why does `ai-orchestration` use `"type": "module"` in `package.json`?**
   - So the codebase can use standard ES Modules (`import`/`export`) consistently with `sandbox/server`, `sandbox/router`, and `sandbox/agent`.

### Architecture & Agent Mechanics
9. **What is a ReAct agent, and how does `createAgent` implement it?**
   - ReAct stands for *Reasoning + Acting*. `createAgent` compiles a LangGraph `StateGraph` where a `model_request` node asks the LLM to reason and optionally emit `tool_calls`, a conditional edge routes tool calls to a `tools` node (`ToolNode`), and tool results (`ToolMessage`) loop back to `model_request` until the LLM replies with no tool calls (`END`).
10. **How does the agent know `projectId` and `writer` inside `tools.js` if tools are created at startup?**
    - `agent.routes.js` passes `{ context: { projectId, writer: writeSseEvent } }` as the second argument to `agent.stream(...)`. LangGraph's `ToolNode` forwards that `RunnableConfig` as the second parameter (`config`) to every tool function.
11. **What does `streamMode: "values"` do?**
    - In LangGraph, `"values"` emits the full updated graph state (`{ messages: [...] }`) after each node finishes, allowing `agent.routes.js` to retain `lastState` and extract the final assistant message once the stream ends.
12. **Why do we need `extractFinalAssistantText(lastState?.messages)` instead of just taking `messages[messages.length - 1]`?**
    - It is safer: scanning backward for an `ai`/`assistant` message with `!msg.tool_calls?.length` ensures we never accidentally send an intermediate tool-calling `AIMessage` (which may have empty text) or a raw `ToolMessage` to the user.
13. **What happens when `modelFallbackMiddleware` triggers?**
    - It wraps `model_request` via `wrapModelCall`. If `primaryModel` (`groqModel`) throws any exception, it catches the error and replays the same `ModelRequest` against `geminiModel`.
14. **Why is `recursionLimit: 100` set on the agent?**
    - To prevent infinite loops (for example, an LLM repeatedly failing syntax checks or calling `list_files` forever) while still allowing large multi-file React builds (~50 model+tool cycles), which might exceed LangGraph's lower default limit.
15. **How does `getAgentBaseUrl` work across local development and Kubernetes?**
    - First it checks `AGENT_BASE_URL` (substituting `{projectId}`). Next, if `KUBERNETES_SERVICE_HOST` is present (injected automatically inside K8s Pods), it uses `http://sandbox-service-${projectId}:3000`. Otherwise it falls back to `http://${projectId}.agent.localhost` via `sandbox/router`.

### Tools & Guardrails
16. **Why does `tools.js` have `normalizeWorkspacePath` if `sandbox/agent` already has `resolveWorkspacePath`?**
    - `sandbox/agent`'s `resolveWorkspacePath` treats `/workspace/src/App.jsx` as an absolute path outside `/workspace` and rejects it! `normalizeWorkspacePath` strips `/workspace/`, `./`, and leading `/` so valid LLM intents succeed on the first try.
17. **How does `validateFileSyntax` work, and why use `@babel/parser`?**
    - Before sending files to `sandbox/agent`, it checks `.json` with `JSON.parse` and `.js/.jsx/.mjs/.cjs/.ts/.tsx` with `@babel/parser` (enabling `jsx` and `typescript` plugins by extension). Babel parses modern JSX and ESM syntax cleanly without needing a full bundler run.
18. **Why does `writeFilesBatch` reject the *entire* batch if one file has a syntax error?**
    - To avoid leaving the workspace in a half-updated broken state (for instance, `App.jsx` importing a component whose write failed). Atomic batch rejection lets the LLM fix the error and retry cleanly.
19. **Wait—if `sandbox/agent` does the same `writeFile` for `POST /create-files` and `PATCH /update-files`, why have two tools (`create_files` and `update_files`)?**
    - Two reasons: first, it matches `sandbox/agent`'s two distinct REST endpoints and payload keys (`files` vs `updates`); second, separating creation vs modification in the prompt encourages the agent to read existing files before using `update_files`.
20. **Why is `REQUEST_TIMEOUT_MS` set to 15,000 ms (15 seconds)?**
    - Axios has no default timeout (`0`). A 15-second cap prevents a dead or stalled sandbox Pod from hanging the Node event loop connection indefinitely, while giving `sandbox/agent` plenty of time for normal file I/O.

### "Why Not X Instead?" Questions
21. **Why SSE (`text/event-stream`) instead of WebSockets or a normal `res.json()` response?**
    - A normal `res.json()` call blocks for 10–60+ seconds with no feedback and risks reverse-proxy timeouts. SSE works over standard HTTP `POST` without needing a separate WebSocket server or upgrade handshake, which fits one-way server-to-client progress streaming.
22. **Why not stream LLM tokens chunk-by-chunk (`streamMode: "messages"`) instead of only tool progress + final summary?**
    - In a code-writing agent, raw LLM output during tool calls is mostly JSON tool arguments (huge blobs of code). Streaming human-readable tool status lines (`Listing files...`, `Updating files...`) followed by the final summary avoids flooding the UI with raw JSON tool payloads—though adding structured SSE event types later would improve it further.
23. **Why full-file overwrites in `update_files` instead of line diffs / search-and-replace?**
    - Full-file writes avoid line-number drift and brittle patch matching, and `sandbox/agent` only exposes full-file `writeFile` endpoints (`PATCH /update-files`). The trade-off is higher output token cost on large files.
24. **Why LangChain `createAgent` instead of writing a raw `while` loop with the Groq SDK?**
    - `createAgent` gives standardized tool-calling across Groq and Gemini, built-in `modelFallbackMiddleware`, Zod-to-JSON-schema conversion, and LangGraph's `recursionLimit` and state management without reinventing provider adapters.
25. **Why not give the agent a `run_command` / bash tool inside the sandbox?**
    - Security and scope: `sandbox/agent` intentionally exposes only workspace file endpoints (`list`, `read`, `update`, `create`), not arbitrary shell execution. Keeping execution out of `ai-orchestration` limits blast radius, though it means the agent cannot run `npm install` or `vite build` itself.
26. **Why not store chat history in Redis or Postgres right now?**
    - The rest of the Lovable platform currently has no database (everything in `sandbox/` is stateless/K8s-managed). Keeping `ai-orchestration` stateless matches the platform's current stage, though multi-turn editing will require adding a checkpointer + `thread_id` later.

### Tricky / Critique Questions (Honest Answers)
27. **What happens if `sandbox/agent` returns `200 OK` with a per-file error inside `results`?**
    - Today, `writeFilesBatch` only checks Axios HTTP exceptions, so it still writes `"Files updating completed.\n"` to SSE and returns the `results` JSON to the LLM. A good improvement would be inspecting `results` for `"Error ..."` entries before logging completion.
28. **Your `systemPrompt` says the agent can ask a clarifying question, yet the API is stateless. Isn't that contradictory?**
    - Yes—that is a real gap. Because `POST /api/ai/invoke` has no `thread_id` or message history persistence, if the agent stops to ask a question, the next request starts fresh. Fixing this requires passing conversation history or attaching a LangGraph checkpointer.
29. **Why is `temperature` set to `0.7` for a code-generation agent?**
    - `0.7` encourages varied, creative UI copy and design choices, at the cost of less deterministic syntax/tool adherence compared to `0.1–0.2`. That trade-off is partially mitigated by `@babel/parser` validation.
30. **Why is `@langchain/mistralai` in `package.json` if it isn't imported?**
    - It is a leftover unused dependency (alongside `MISTRAL_*` variables in `.env`) and should be removed in a cleanup pass, along with updating the stale `ai-orchestration/SERVICE_DOCUMENTATION.md`.
31. **What happens if a client closes the browser tab mid-generation?**
    - `writeSseEvent` stops writing because of `res.writableEnded`, and the `for await` loop breaks on the next state update. However, because no `AbortController` `signal` is passed into `agent.stream`, the currently running LLM or Axios call finishes in the background first.
32. **What is the biggest security gap before putting this into production?**
    - Zero authentication/authorization on both `POST /api/ai/invoke` and `sandbox/agent`, plus missing rate limiting and error sanitization over SSE.

---

## 13. How to Run and Test It

### Prerequisites
1. **Node.js** with ESM support (installed `node_modules` already exists in `ai-orchestration/`).
2. **Environment variables** in `ai-orchestration/.env` (never commit real keys):
   ```env
   GROQ_MODEL="openai/gpt-oss-120b"
   GEMINI_MODEL="gemini-3.5-flash-lite"
   GROQ_API_KEY="<your-groq-api-key>"
   GEMINI_API_KEY="<your-gemini-api-key>"
   PORT="3000"
   # Optional overrides:
   # SANDBOX_ID="<default-sandbox-uuid>"
   # AGENT_BASE_URL="http://localhost:3001"
   ```
3. **A running `sandbox/agent` target** (either locally or via Kubernetes + `sandbox/router` so `http://{projectId}.agent.localhost` or `AGENT_BASE_URL` responds to `/list-files`, `/read-files`, `/update-files`, `/create-files`).

### Starting the Server
From `ai-orchestration/`:
```powershell
node server.js
```
*(Note: `package.json` currently has no `"start"` or `"dev"` script.)*

Expected console output:
```text
✅ AI ORCHESTRATION server is running on port : 3000
```

### Health Check Requests
```powershell
curl.exe -i http://localhost:3000/api/ai-orchestration/healthz
curl.exe -i http://localhost:3000/api/status/healthz
```
Expected responses (`200 OK`):
```json
{"status":"OK"}
```
and
```json
{"status":"ok"}
```

### Validation Failure Tests (`400 Bad Request`)
Missing `message`:
```powershell
curl.exe -i -X POST http://localhost:3000/api/ai/invoke -H "Content-Type: application/json" -d "{\"projectId\":\"test-id\"}"
```
Expected output (`400`):
```json
{"error":"Request body must include a non-empty 'message' string."}
```

Missing `projectId` (when `SANDBOX_ID` is not set):
```powershell
curl.exe -i -X POST http://localhost:3000/api/ai/invoke -H "Content-Type: application/json" -d "{\"message\":\"Build a hero section\"}"
```
Expected output (`400`):
```json
{"error":"Request body must include a non-empty 'projectId' string."}
```

### End-to-End Streaming Test (`POST /api/ai/invoke`)
Use `-N` (`--no-buffer`) with `curl.exe` so SSE events appear live as they arrive:
```powershell
curl.exe -N -X POST http://localhost:3000/api/ai/invoke ^
  -H "Content-Type: application/json" ^
  -d "{\"message\":\"Update the heading in src/App.jsx to say Welcome to DentalFlow\",\"projectId\":\"<your-sandbox-id>\"}"
```
Expected SSE stream shape (exact wording depends on LLM output):
```text
data: Listing files in project directory...

data: Files listed successfully. Files: eslint.config.js, index.html, package.json, src/App.css, src/App.jsx, src/index.css, src/main.jsx, vite.config.js

data: Reading files: src/App.jsx...

data: Files read successfully.

data: Updating files: src/App.jsx...

data: Files updating completed.

data: Updated `src/App.jsx` so the main heading now reads "Welcome to DentalFlow".
```

### Automated Tests Status
Running `npm test` inside `ai-orchestration/` currently fails immediately:
```text
Error: no test specified
```
*(No automated test suite exists yet, and no live requests were executed during this documentation-only pass.)*

---

## 14. Glossary of Terms Used

- **AI Orchestration:** Coordinating LLMs, prompts, state, tools, validation, and external services to complete a multi-step goal rather than a single text completion.
- **ReAct (Reasoning + Acting):** An agent loop pattern where an LLM alternates between reasoning about the next step, calling a tool, and observing the tool's output until finished.
- **LangChain (`langchain`):** High-level JavaScript/TypeScript framework providing `createAgent`, `tool()`, model wrappers, and middleware abstractions.
- **LangGraph (`@langchain/langgraph`):** Graph-based runtime beneath `createAgent` that models agent execution as nodes (`model_request`, `tools`), edges, and shared state (`messages`).
- **`StateGraph`:** A LangGraph workflow where each node reads from and writes updates to a shared state object.
- **Middleware (`modelFallbackMiddleware`):** A wrapper hook (`wrapModelCall`) that intercepts every model invocation so cross-cutting behavior like fallback happens without changing tool or route code.
- **Tool Calling (Function Calling):** An LLM capability where the model outputs structured JSON (`{ name, args }`) matching a declared tool schema instead of freeform prose.
- **Zod:** A schema validation library (`z.object(...)`) used here to define tool input shapes and enforce non-empty arrays/strings.
- **AST (Abstract Syntax Tree) / `@babel/parser`:** A tree representation of source code structure. `@babel/parser` parses JS/JSX/TS/TSX into an AST without executing it, catching syntax errors immediately.
- **SSE (Server-Sent Events):** An HTTP streaming protocol (`Content-Type: text/event-stream`) where the server pushes `data: ...\n\n` frames to the client over a single open HTTP response.
- **`streamMode: "values"`:** A LangGraph streaming option that emits the full state snapshot after each node completes.
- **`recursionLimit`:** LangGraph's maximum number of graph steps allowed in a single run (`100` here) to prevent infinite loops.
- **`RunnableConfig` / `context`:** Per-invocation metadata passed into `agent.stream(..., { context })` that LangGraph forwards to nodes and tools without mutating global singletons.
- **Sandbox / Sidecar / `emptyDir`:** Each user project runs inside an isolated Kubernetes Pod containing two side-by-side containers (`template` for Vite, `agent` for file APIs) sharing an ephemeral Pod-lifetime `emptyDir` volume mounted at `/workspace`.
- **`ClusterIP`:** A Kubernetes internal Service type (`sandbox-service-{id}`) reachable only inside the cluster via DNS.
- **Path Traversal:** An attack where `../` or absolute paths escape the intended directory; mitigated by `normalizeWorkspacePath` (`tools.js`) and `resolveWorkspacePath` (`sandbox/agent`).
- **Temperature:** An LLM sampling parameter (`0.7` here) controlling output randomness (`0` = deterministic, higher = more creative).
- **Vite HMR (Hot Module Replacement):** Vite's live-reload mechanism that updates the browser preview immediately when files in `/workspace` change.

---

## Unverified Parts & Top 5 Things to Understand First

### Unverified Parts
1. **Pre-session implementation journey & past bugs (Chapters 6, 7, 8, 9):** Because `ai-orchestration/src/` is untracked in Git and there is no earlier conversation history in this session, the exact order of edits, original user prompts, and runtime bugs encountered before this doc was written are **Not verified**.
2. **Reason behind uncommitted `sandbox/router` `httpxy` changes:** Observable in `git diff`, but the exact bug that triggered the change is **Inferred**.
3. **Runtime behavior under live load:** No live server run, SSE stream test, or Groq-to-Gemini failover test was executed during this documentation-only task.

### The 5 Things You Must Understand First
1. **The ReAct loop (`createAgent` in `code.agent.js`):** How `model_request` <-> `tools` loops via `AIMessage.tool_calls` and `ToolMessage` until an `AIMessage` has no tool calls (or hits `recursionLimit: 100`).
2. **How request-scoped data reaches singleton tools (`config.context`):** `agent.routes.js` creates `writeSseEvent` per request and passes `{ projectId, writer }` via `agent.stream(..., { context })`, which `tools.js` reads via `config?.context`.
3. **The sandbox HTTP bridge (`getAgentBaseUrl` + `sandbox/agent`):** How `tools.js` routes to `AGENT_BASE_URL`, `sandbox-service-{id}:3000` (K8s), or `{id}.agent.localhost` (local router), and why `normalizeWorkspacePath` exists.
4. **Pre-write safety (`validateFileSyntax` + `writeFilesBatch`):** Why `@babel/parser` checks every JS/JSX/TS/TSX/JSON file before sending a batch, and why a single syntax error aborts the whole batch.
5. **The honest gaps you should bring up yourself in a viva/review:** Stateless single-turn API (no checkpointer), no shell execution tool (`npm install` / `vite build`), no auth/rate-limiting, unused `@langchain/mistralai`, and zero automated tests.
