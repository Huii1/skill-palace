import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { estimateTokens } from "../core/skill-parser.js";
import type { CachedMcpTool, McpServerRecord } from "../core/types.js";

interface ActiveHandle {
  serverId: string;
  client: Client;
  transport: { close: () => Promise<void> };
  connectedAt: number;
  lastUsedAt: number;
  idleTimer?: NodeJS.Timeout;
  idleTimeoutMs: number;
  calls: number;
  failures: number;
  totalLatencyMs: number;
  lastError?: string;
}

export interface PoolRuntimeEntry {
  serverId: string;
  connectedAt: string;
  lastUsedAt: string;
  idleTimeoutMs: number;
  calls: number;
  failures: number;
  avgLatencyMs: number;
  lastError?: string;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
        timer.unref?.();
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isReconnectableError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("closed") ||
    msg.includes("broken pipe") ||
    msg.includes("epipe") ||
    msg.includes("econnreset") ||
    msg.includes("not connected") ||
    msg.includes("eof") ||
    msg.includes("terminated")
  );
}

/**
 * Self-healing Lazy-loading MCP downstream process pool (v3.0):
 * - Downstream MCP servers stay dormant (0 processes, 0 memory) until first use.
 * - Supports Stdio, SSE (with custom headers), and Streamable HTTP (with custom headers).
 * - Automatically detects unexpected disconnects/crashes and self-heals via 1 transparent reconnect.
 * - Enforces per-server or default call timeouts and tracks per-server latency/error telemetry.
 */
export class LazyMcpPool {
  private readonly handles = new Map<string, ActiveHandle>();
  private readonly connecting = new Map<string, Promise<ActiveHandle>>();
  private defaultIdleTimeoutMs: number;
  private defaultCallTimeoutMs: number;

  constructor(defaultIdleTimeoutMs = 10 * 60 * 1000, defaultCallTimeoutMs = 60_000) {
    this.defaultIdleTimeoutMs = defaultIdleTimeoutMs;
    this.defaultCallTimeoutMs = defaultCallTimeoutMs;
  }

  setDefaultIdleTimeout(ms: number): void {
    this.defaultIdleTimeoutMs = Math.max(10_000, ms);
  }

  setDefaultCallTimeout(ms: number): void {
    this.defaultCallTimeoutMs = Math.max(5_000, ms);
  }

  getRuntimeStats(): PoolRuntimeEntry[] {
    return Array.from(this.handles.values()).map((h) => ({
      serverId: h.serverId,
      connectedAt: new Date(h.connectedAt).toISOString(),
      lastUsedAt: new Date(h.lastUsedAt).toISOString(),
      idleTimeoutMs: h.idleTimeoutMs,
      calls: h.calls,
      failures: h.failures,
      avgLatencyMs: h.calls > 0 ? Math.round(h.totalLatencyMs / h.calls) : 0,
      lastError: h.lastError
    }));
  }

  private scheduleIdleClose(handle: ActiveHandle): void {
    if (handle.idleTimer) clearTimeout(handle.idleTimer);
    handle.idleTimer = setTimeout(() => {
      void this.closeServer(handle.serverId);
    }, handle.idleTimeoutMs);
    handle.idleTimer.unref?.();
  }

  async ensureConnected(server: McpServerRecord): Promise<ActiveHandle> {
    const existing = this.handles.get(server.id);
    if (existing) {
      existing.lastUsedAt = Date.now();
      this.scheduleIdleClose(existing);
      return existing;
    }

    const inflight = this.connecting.get(server.id);
    if (inflight) return inflight;

    const promise = this.connectInternal(server).finally(() => {
      this.connecting.delete(server.id);
    });
    this.connecting.set(server.id, promise);
    return promise;
  }

  private async connectInternal(server: McpServerRecord): Promise<ActiveHandle> {
    const client = new Client(
      { name: "skill-palace-gateway", version: "3.0.0" },
      { capabilities: {} }
    );

    let transport: StdioClientTransport | SSEClientTransport | StreamableHTTPClientTransport;

    if (server.transport.type === "stdio") {
      const mergedEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (typeof v === "string") mergedEnv[k] = v;
      }
      if (server.transport.env) {
        for (const [k, v] of Object.entries(server.transport.env)) {
          if (typeof v === "string") mergedEnv[k] = v;
        }
      }

      transport = new StdioClientTransport({
        command: server.transport.command,
        args: server.transport.args || [],
        env: mergedEnv,
        cwd: server.transport.cwd,
        stderr: "pipe"
      });
    } else if (server.transport.type === "sse") {
      const headers = server.transport.headers;
      transport = headers && Object.keys(headers).length > 0
        ? new SSEClientTransport(new URL(server.transport.url), {
            requestInit: { headers },
            eventSourceInit: {
              fetch: (url, init) => fetch(url, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), ...headers } })
            }
          })
        : new SSEClientTransport(new URL(server.transport.url));
    } else {
      const headers = server.transport.headers;
      transport = headers && Object.keys(headers).length > 0
        ? new StreamableHTTPClientTransport(new URL(server.transport.url), {
            requestInit: { headers }
          })
        : new StreamableHTTPClientTransport(new URL(server.transport.url));
    }

    const connectTimeout = Math.min(30_000, server.callTimeoutMs ?? this.defaultCallTimeoutMs);
    await withTimeout(client.connect(transport), connectTimeout, `Connect MCP "${server.id}"`);

    const idleTimeoutMs = server.idleTimeoutMs ?? this.defaultIdleTimeoutMs;
    const handle: ActiveHandle = {
      serverId: server.id,
      client,
      transport,
      connectedAt: Date.now(),
      lastUsedAt: Date.now(),
      idleTimeoutMs,
      calls: 0,
      failures: 0,
      totalLatencyMs: 0
    };

    // Evict crashed/closed handles immediately so the next request transparently reconnects
    client.onclose = () => {
      if (this.handles.get(server.id) === handle) {
        this.handles.delete(server.id);
        if (handle.idleTimer) clearTimeout(handle.idleTimer);
      }
    };

    this.handles.set(server.id, handle);
    this.scheduleIdleClose(handle);
    return handle;
  }

  async introspectTools(server: McpServerRecord): Promise<CachedMcpTool[]> {
    const timeoutMs = server.callTimeoutMs ?? this.defaultCallTimeoutMs;
    const execOnce = async (): Promise<CachedMcpTool[]> => {
      const handle = await this.ensureConnected(server);
      handle.lastUsedAt = Date.now();
      this.scheduleIdleClose(handle);
      const t0 = Date.now();
      try {
        const res = await withTimeout(handle.client.listTools(), timeoutMs, `listTools("${server.id}")`);
        handle.calls += 1;
        handle.totalLatencyMs += Date.now() - t0;
        const rawTools = res.tools || [];
        return rawTools.map((t) => {
          const serialized = JSON.stringify({
            name: t.name,
            description: t.description || "",
            inputSchema: t.inputSchema || {}
          });
          return {
            name: t.name,
            description: t.description || "",
            inputSchema: (t.inputSchema || {}) as Record<string, unknown>,
            estimatedTokens: estimateTokens(serialized)
          };
        });
      } catch (err) {
        handle.failures += 1;
        handle.lastError = err instanceof Error ? err.message : String(err);
        throw err;
      }
    };

    try {
      return await execOnce();
    } catch (err) {
      if (isReconnectableError(err)) {
        await this.closeServer(server.id);
        return execOnce();
      }
      throw err;
    }
  }

  async callTool(
    server: McpServerRecord,
    toolName: string,
    args: Record<string, unknown> = {}
  ): Promise<unknown> {
    const timeoutMs = server.callTimeoutMs ?? this.defaultCallTimeoutMs;
    const execOnce = async (): Promise<unknown> => {
      const handle = await this.ensureConnected(server);
      handle.lastUsedAt = Date.now();
      this.scheduleIdleClose(handle);
      const t0 = Date.now();
      try {
        const result = await withTimeout(
          handle.client.callTool({ name: toolName, arguments: args }),
          timeoutMs,
          `callTool("${server.id}::${toolName}")`
        );
        handle.calls += 1;
        handle.totalLatencyMs += Date.now() - t0;
        return result;
      } catch (err) {
        handle.failures += 1;
        handle.lastError = err instanceof Error ? err.message : String(err);
        throw err;
      }
    };

    try {
      return await execOnce();
    } catch (err) {
      if (isReconnectableError(err)) {
        await this.closeServer(server.id);
        return execOnce();
      }
      throw err;
    }
  }

  async closeServer(serverId: string): Promise<void> {
    const handle = this.handles.get(serverId);
    if (!handle) return;
    this.handles.delete(serverId);
    if (handle.idleTimer) clearTimeout(handle.idleTimer);
    try {
      await handle.client.close();
    } catch {
      // ignore teardown errors
    }
    try {
      await handle.transport.close();
    } catch {
      // ignore teardown errors
    }
  }

  async shutdownAll(): Promise<void> {
    const ids = Array.from(this.handles.keys());
    await Promise.allSettled(ids.map((id) => this.closeServer(id)));
  }
}
