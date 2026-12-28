import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { LazyMcpPool } from "./pool.js";
import { createPalaceMcpServer, type PalaceServerOptions } from "./server.js";

export interface PalaceHttpGatewayOptions extends PalaceServerOptions {
  port?: number;
  host?: string;
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return undefined;
  return JSON.parse(raw);
}

/**
 * Shared local Streamable HTTP MCP Gateway (`palace serve --http`).
 * Lets multiple AI clients (Claude, Cursor, Codex, Antigravity, scripts) share ONE warm
 * LazyMcpPool and in-memory gateway instead of spawning duplicate child processes.
 */
export async function startPalaceHttpGateway(options: PalaceHttpGatewayOptions = {}): Promise<{
  url: string;
  port: number;
  pool: LazyMcpPool;
  close: () => Promise<void>;
}> {
  const host = options.host || "127.0.0.1";
  const port = options.port ?? 4790;
  const sharedPool = options.sharedPool || new LazyMcpPool();

  const sessions = new Map<
    string,
    { transport: StreamableHTTPServerTransport; closeServer: () => Promise<void> }
  >();

  const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url || "/", `http://${host}:${port}`);

    // Localhost-only CORS headers for local developer tools
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, mcp-session-id, Accept");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (url.pathname === "/health" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: true,
          mode: "streamable-http",
          version: "3.0.0",
          activeSessions: sessions.size,
          warmPool: sharedPool.getRuntimeStats()
        })
      );
      return;
    }

    if (url.pathname !== "/mcp") {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found. Use POST/GET/DELETE /mcp or GET /health." }));
      return;
    }

    try {
      const sessionIdHeader = req.headers["mcp-session-id"];
      const sessionId = Array.isArray(sessionIdHeader) ? sessionIdHeader[0] : sessionIdHeader;

      if (req.method === "POST") {
        const body = await readJsonBody(req);
        if (sessionId && sessions.has(sessionId)) {
          await sessions.get(sessionId)!.transport.handleRequest(req, res, body);
          return;
        }

        if (!sessionId && isInitializeRequest(body)) {
          const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (sid) => {
              sessions.set(sid, {
                transport,
                closeServer: async () => {
                  try {
                    await mcp.server.close();
                  } catch {
                    // ignore
                  }
                }
              });
            }
          });

          const mcp = createPalaceMcpServer({
            ...options,
            sharedPool
          });

          transport.onclose = () => {
            if (transport.sessionId) {
              sessions.delete(transport.sessionId);
            }
          };

          await mcp.server.connect(transport);
          await transport.handleRequest(req, res, body);
          return;
        }

        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32000, message: "Bad Request: missing valid mcp-session-id or initialize payload." },
            id: null
          })
        );
        return;
      }

      if (req.method === "GET" || req.method === "DELETE") {
        if (!sessionId || !sessions.has(sessionId)) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid or missing mcp-session-id" }));
          return;
        }
        await sessions.get(sessionId)!.transport.handleRequest(req, res);
        return;
      }

      res.writeHead(405, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Method not allowed" }));
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    httpServer.once("error", rejectListen);
    httpServer.listen(port, host, () => resolveListen());
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;

  return {
    url: `http://${host}:${actualPort}/mcp`,
    port: actualPort,
    pool: sharedPool,
    close: async () => {
      for (const s of sessions.values()) {
        await s.transport.close().catch(() => {});
        await s.closeServer().catch(() => {});
      }
      sessions.clear();
      await sharedPool.shutdownAll();
      await new Promise<void>((resolveClose) => httpServer.close(() => resolveClose()));
    }
  };
}
