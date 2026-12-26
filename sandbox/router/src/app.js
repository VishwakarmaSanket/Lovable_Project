import express from "express";
import morgan from "morgan";
import { createProxyMiddleware } from "http-proxy-middleware";
import { createProxyServer } from "httpxy";
import http from "http";
import { refreshTTL } from "./config/redis.js";

const app = express();

app.use(morgan("combined"));

app.get("/api/status/healthz", (req, res) => {
  res.status(200).json({ status: "ok" });
});

app.get("/api/status/readyz", (req, res) => {
  res.status(200).json({ status: "ready" });
});

const proxies = {};
const agentProxies = {};

function getProxy(sandboxId) {
  const target = `http://sandbox-service-${sandboxId}`;

  if (!proxies[sandboxId]) {
    proxies[sandboxId] = createProxyMiddleware({
      target,
      changeOrigin: true,
    });
  }

  return proxies[sandboxId];
}

function getAgentProxy(sandboxId) {
  const target = `http://sandbox-service-${sandboxId}:3000`;

  if (!agentProxies[sandboxId]) {
    agentProxies[sandboxId] = createProxyMiddleware({
      target,
      changeOrigin: true,
    });
  }

  return agentProxies[sandboxId];
}

function getSandboxInfo(host) {
  if (!host) return null;

  const hostname = host.split(":")[0];
  const parts = hostname.split(".");

  if (
    parts.length < 3 ||
    !parts[0] ||
    !["preview", "agent"].includes(parts[1])
  ) {
    return null;
  }

  return {
    sandboxId: parts[0],
    type: parts[1],
  };
}

app.use(async (req, res, next) => {
  const info = getSandboxInfo(req.headers.host);

  if (!info) {
    return res.status(404).send("Unknown preview or agent host");
  }

  try {
    await refreshTTL(info.sandboxId);
  } catch (err) {
    console.error("Failed to refresh sandbox TTL:", err.message);
  }

  if (info.type === "preview") {
    return getProxy(info.sandboxId)(req, res, next);
  }

  return getAgentProxy(info.sandboxId)(req, res, next);
});

const wsProxy = createProxyServer({
  changeOrigin: true,
});

wsProxy.on("error", (err, req, socket) => {
  console.error("WebSocket proxy error:", err.message);
  socket?.destroy();
});

const server = http.createServer(app);

server.on("upgrade", (req, socket, head) => {
  const info = getSandboxInfo(req.headers.host);

  if (!info) {
    socket.destroy();
    return;
  }

  socket.on("error", () => socket.destroy());

  const target =
    info.type === "preview"
      ? `http://sandbox-service-${info.sandboxId}`
      : `http://sandbox-service-${info.sandboxId}:3000`;

  wsProxy.ws(req, socket, { target }, head).catch(() => socket.destroy());
});

export default server;
