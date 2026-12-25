import { Router } from "express";
import agent from "../ai-agents/code.agent.js";

const agentRouter = Router();

/**
 * Extracts the final assistant message text (with no pending tool calls) from LangGraph state.
 */
const extractFinalAssistantText = (messages = []) => {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    const role = msg.role ?? msg._getType?.();
    if ((role === "ai" || role === "assistant") && !msg.tool_calls?.length) {
      return typeof msg.content === "string"
        ? msg.content
        : JSON.stringify(msg.content);
    }
  }
  return "";
};

agentRouter.post("/invoke", async (req, res) => {
  const { message, projectId: bodyProjectId } = req.body ?? {};
  const projectId = bodyProjectId || process.env.SANDBOX_ID;

  if (typeof message !== "string" || !message.trim()) {
    return res.status(400).json({
      error: "Request body must include a non-empty 'message' string.",
    });
  }

  if (typeof projectId !== "string" || !projectId.trim()) {
    return res.status(400).json({
      error: "Request body must include a non-empty 'projectId' string.",
    });
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });

  const writeSseEvent = (text) => {
    if (res.writableEnded) return;
    const lines = String(text).replace(/\r\n/g, "\n").split("\n");
    if (lines.length > 1 && lines[lines.length - 1] === "") {
      lines.pop();
    }
    const payload = lines.map((line) => `data: ${line}`).join("\n");
    res.write(`${payload}\n\n`);
  };

  try {
    const stream = await agent.stream(
      { messages: [{ role: "user", content: message }] },
      { context: { projectId, writer: writeSseEvent }, streamMode: "values" },
    );

    let lastState = null;
    for await (const state of stream) {
      if (res.writableEnded) break;
      lastState = state;
    }

    const finalText = extractFinalAssistantText(lastState?.messages);
    if (finalText) {
      writeSseEvent(finalText);
    }

    if (!res.writableEnded) {
      res.end();
    }
  } catch (error) {
    console.error("Error invoking agent:", error);
    if (res.headersSent) {
      if (!res.writableEnded) {
        writeSseEvent(`Error invoking agent: ${error.message}`);
        res.end();
      }
    } else {
      res.status(500).json({ error: "Failed to invoke agent" });
    }
  }
});

export default agentRouter;
