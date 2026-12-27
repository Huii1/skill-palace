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
}

export interface PoolRuntimeEntry {
  serverId: string;
  connectedAt: string;
  lastUsedAt: string;
  idleTimeoutMs: number;
}

/**
 * Lazy-loading MCP downstream process pool.
 * Downstream MCP servers stay completely dormant (0 processes, 0 memory) until
 * first inspected or invoked, then stay warm for fast reuse and sleep after idle timeout.
 */
export class LazyMcpPool {
  private readonly handles = new Map<string, ActiveHandle>();
  private readonly connecting = new Map<string, Promise<ActiveHandle>>();
  private defaultIdleTimeoutMs: number;

  constructor(defaultIdleTimeoutMs = 10 * 60 * 1000) {
    this.defaultIdleTimeoutMs = defaultIdleTimeoutMs;
  }

  setDefaultIdleTimeout(ms: number): void {
    this.defaultIdleTimeoutMs = Math.max(10_000, ms);
  }

  getRuntimeStats(): PoolRuntimeEntry[] {
    return Array.from(this.handles.values()).map((h) => ({
      serverId: h.serverId,
      connectedAt: new Date(h.connectedAt).toISOString(),
      lastUsedAt: new Date(h.lastUsedAt).toISOString(),
      idleTimeoutMs: h.idleTimeoutMs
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
      { name: "skill-palace-gateway", version: "0.1.0" },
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
      transport = new SSEClientTransport(new URL(server.transport.url));
    } else {
      transport = new StreamableHTTPClientTransport(new URL(server.transport.url));
    }

    await client.connect(transport);

    const idleTimeoutMs = server.idleTimeoutMs ?? this.defaultIdleTimeoutMs;
    const handle: ActiveHandle = {
      serverId: server.id,
      client,
      transport,
      connectedAt: Date.now(),
      lastUsedAt: Date.now(),
      idleTimeoutMs
    };

    this.handles.set(server.id, handle);
    this.scheduleIdleClose(handle);
    return handle;
  }

  async introspectTools(server: McpServerRecord): Promise<CachedMcpTool[]> {
    const handle = await this.ensureConnected(server);
    handle.lastUsedAt = Date.now();
    this.scheduleIdleClose(handle);

    const res = await handle.client.listTools();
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
  }

  async callTool(
    server: McpServerRecord,
    toolName: string,
    args: Record<string, unknown> = {}
  ): Promise<unknown> {
    const handle = await this.ensureConnected(server);
    handle.lastUsedAt = Date.now();
    this.scheduleIdleClose(handle);

    return handle.client.callTool({
      name: toolName,
      arguments: args
    });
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
