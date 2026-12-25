import express from "express";
import morgan from "morgan";
import { createProxyMiddleware } from "http-proxy-middleware";
import { createProxyServer } from "httpxy";
import http from "http";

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

function getProxy(sandboxID) {
  const target = `http://sandbox-service-${sandboxID}`;

  if (!proxies[sandboxID]) {
    proxies[sandboxID] = createProxyMiddleware({
      target,
      changeOrigin: true,
    });
  }

  return proxies[sandboxID];
}

function getAgentProxy(sandboxID) {
  const target = `http://sandbox-service-${sandboxID}:3000`;

  if (!agentProxies[sandboxID]) {
    agentProxies[sandboxID] = createProxyMiddleware({
      target,
      changeOrigin: true,
    });
  }

  return agentProxies[sandboxID];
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
    sandboxID: parts[0],
    type: parts[1],
  };
}

app.use((req, res, next) => {
  const info = getSandboxInfo(req.headers.host);

  if (!info) {
    return res.status(404).send("Unknown preview or agent host");
  }

  if (info.type === "preview") {
    return getProxy(info.sandboxID)(req, res, next);
  }

  return getAgentProxy(info.sandboxID)(req, res, next);
});

// Explicit WebSocket upgrade handling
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

  const target =
    info.type === "preview"
      ? `http://sandbox-service-${info.sandboxID}`
      : `http://sandbox-service-${info.sandboxID}:3000`;

  wsProxy.ws(req, socket, { target }, head).catch(() => socket.destroy());
});

export default server;
