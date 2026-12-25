import { parse } from "@babel/parser";
import path from "node:path";
import axios from "axios";
import { tool } from "langchain";
import * as z from "zod";

const REQUEST_TIMEOUT_MS = 15000;

const getWriter = (config) => config?.context?.writer ?? (() => {});

/**
 * Resolves the sandbox agent base URL for either in-cluster K8s DNS or local ingress routing.
 */
const getAgentBaseUrl = (config) => {
  const projectId = config?.context?.projectId || process.env.SANDBOX_ID;

  if (!projectId) {
    throw new Error(
      "Missing projectId in tool context (config.context.projectId or SANDBOX_ID)",
    );
  }

  if (process.env.AGENT_BASE_URL) {
    return process.env.AGENT_BASE_URL.replace("{projectId}", projectId).replace(
      /\/+$/,
      "",
    );
  }

  if (process.env.KUBERNETES_SERVICE_HOST) {
    return `http://sandbox-service-${projectId}:3000`;
  }

  return `http://${projectId}.agent.localhost`;
};

/**
 * Normalizes LLM-provided paths into workspace-relative paths expected by sandbox/agent.
 */
const normalizeWorkspacePath = (filePath) => {
  const normalized = String(filePath ?? "")
    .trim()
    .replace(/\\/g, "/");

  if (normalized === "/workspace" || normalized === "/workspace/") {
    return "";
  }

  return normalized
    .replace(/^\/workspace\//, "")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");
};

const formatToolError = (action, error) => {
  const message =
    error?.response?.data?.message || error?.message || "Unknown error";
  return JSON.stringify({
    status: "error",
    action,
    message,
  });
};

const JS_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".cjs"]);
const TS_EXTENSIONS = new Set([".ts", ".tsx"]);

/**
 * Validates JS/JSX/TS/TSX/JSON syntax before sending files to the sandbox.
 */
const validateFileSyntax = (filePath, content) => {
  const ext = path.posix.extname(filePath.toLowerCase());

  if (ext === ".json") {
    try {
      JSON.parse(content);
      return null;
    } catch (err) {
      return `${filePath}: Invalid JSON (${err.message})`;
    }
  }

  if (JS_EXTENSIONS.has(ext) || TS_EXTENSIONS.has(ext)) {
    const plugins = [];
    if (TS_EXTENSIONS.has(ext)) plugins.push("typescript");
    if (ext === ".jsx" || ext === ".tsx" || ext === ".js") plugins.push("jsx");

    try {
      parse(content, {
        sourceType: "unambiguous",
        plugins,
      });
      return null;
    } catch (err) {
      const line = err?.loc?.line ?? "?";
      const column = err?.loc?.column !== undefined ? err.loc.column + 1 : "?";
      return `${filePath}:${line}:${column}: ${err.message}`;
    }
  }

  return null;
};

const fileWriteSchema = z.object({
  files: z
    .array(
      z.object({
        file: z
          .string()
          .min(1)
          .describe(
            "The path of the file relative to the project root (e.g., 'src/App.jsx')",
          ),
        content: z.string().describe("The full content for the file"),
      }),
    )
    .min(1)
    .describe("The list of files and their full contents"),
});

/**
 * Shared handler for batch file creation and update endpoints on the sandbox agent.
 */
const writeFilesBatch = async ({
  method,
  endpoint,
  payloadKey,
  files = [],
  verb,
  config,
}) => {
  const writer = getWriter(config);

  if (!files.length) {
    return JSON.stringify({
      status: "error",
      message: "No files provided",
    });
  }

  const normalizedFiles = files.map(({ file, content }) => ({
    file: normalizeWorkspacePath(file),
    content,
  }));

  const validationErrors = normalizedFiles
    .map(({ file, content }) => validateFileSyntax(file, content))
    .filter(Boolean);

  if (validationErrors.length > 0) {
    writer(`Syntax validation failed: ${validationErrors.join(" | ")}\n`);
    return JSON.stringify({
      status: "error",
      message:
        "Syntax validation failed; no files were written. Fix these syntax errors and retry.",
      errors: validationErrors,
    });
  }

  const fileNames = normalizedFiles.map((entry) => entry.file).join(", ");

  writer(`${verb} files: ${fileNames}...\n`);

  try {
    const baseUrl = getAgentBaseUrl(config);
    const response = await axios({
      method,
      url: `${baseUrl}${endpoint}`,
      data: { [payloadKey]: normalizedFiles },
      timeout: REQUEST_TIMEOUT_MS,
    });

    writer(`Files ${verb.toLowerCase()} completed.\n`);
    return JSON.stringify(response.data.results ?? response.data);
  } catch (error) {
    const errPayload = formatToolError(verb.toLowerCase(), error);
    writer(`Failed while ${verb.toLowerCase()} files: ${error.message}\n`);
    return errPayload;
  }
};

export const listFiles = tool(
  async (_input, config) => {
    const writer = getWriter(config);
    writer("Listing files in project directory...\n");

    try {
      const baseUrl = getAgentBaseUrl(config);
      const response = await axios.get(`${baseUrl}/list-files`, {
        timeout: REQUEST_TIMEOUT_MS,
      });
      const files = response.data.files ?? [];

      writer(`Files listed successfully. Files: ${files.join(", ")}\n`);
      return JSON.stringify(files);
    } catch (error) {
      writer(`Failed to list files: ${error.message}\n`);
      return formatToolError("list_files", error);
    }
  },
  {
    name: "list_files",
    description:
      "List all files present inside the project directory. Always call this first to inspect the workspace structure before reading or editing files.",
    schema: z.object({}),
  },
);

export const readFiles = tool(
  async ({ files = [] }, config) => {
    const writer = getWriter(config);
    const normalizedFiles = files
      .map(normalizeWorkspacePath)
      .filter((file) => file.length > 0);

    if (!normalizedFiles.length) {
      return JSON.stringify({
        status: "error",
        message: "No valid file paths were provided",
      });
    }

    writer(`Reading files: ${normalizedFiles.join(", ")}...\n`);

    try {
      const baseUrl = getAgentBaseUrl(config);
      const response = await axios.get(`${baseUrl}/read-files`, {
        params: { files: normalizedFiles.join(",") },
        timeout: REQUEST_TIMEOUT_MS,
      });

      writer("Files read successfully.\n");
      return JSON.stringify(response.data);
    } catch (error) {
      writer(`Failed to read files: ${error.message}\n`);
      return formatToolError("read_files", error);
    }
  },
  {
    name: "read_files",
    description:
      "Read the contents of specified files. Always read relevant files before modifying them.",
    schema: z.object({
      files: z
        .array(z.string().min(1))
        .min(1)
        .describe(
          "List of file paths relative to the project root (as returned by list_files, e.g., 'src/App.jsx')",
        ),
    }),
  },
);

export const updateFiles = tool(
  async ({ files = [] }, config) =>
    writeFilesBatch({
      method: "patch",
      endpoint: "/update-files",
      payloadKey: "updates",
      files,
      verb: "Updating",
      config,
    }),
  {
    name: "update_files",
    description:
      "Update the contents of existing files (or create them if missing) in a single batch. Provide the complete file content for each file.",
    schema: fileWriteSchema,
  },
);

export const createFiles = tool(
  async ({ files = [] }, config) =>
    writeFilesBatch({
      method: "post",
      endpoint: "/create-files",
      payloadKey: "files",
      files,
      verb: "Creating",
      config,
    }),
  {
    name: "create_files",
    description:
      "Create one or more new files with their initial contents in a single batch. Parent directories are created automatically.",
    schema: fileWriteSchema,
  },
);

export const sandboxTools = [listFiles, readFiles, updateFiles, createFiles];
