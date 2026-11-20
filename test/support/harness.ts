/**
 * Test harness: the ONE seam every test goes through.
 *
 *   const h = await createTestServer();                 // fake site + fake clock + temp cache dir
 *   const res = await h.callTool("search", { query: "Hades" });
 *   res.structuredContent / res.text / res.isError / res.images
 *   h.site.requests, h.site.enqueue(url, responses.tooManyRequests(2)), h.clock.advance(ms)
 *   const h2 = await h.restart();                       // new server, same site/clock/cacheDir
 *
 * Servers are closed and temp dirs removed automatically at the end of the test.
 * A request the fake site has no fixture/script for makes callTool THROW (FakeSiteMiss).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { onTestFinished } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { createServer, type ServerOptions } from "../../src/server.js";
import type { SiteTransport } from "../../src/site/transport.js";
import { FakeClock } from "./fake-clock.js";
import { FakeSite, FakeSiteMiss } from "./fake-site.js";

export interface ToolCallResult {
  raw: CallToolResult;
  isError: boolean;
  /** All text content blocks joined with "\n". */
  text: string;
  structuredContent: any;
  images: { data: string; mimeType: string }[];
}

export interface TestServerOptions {
  /** Defaults to a fresh FakeSite bound to the fake clock. */
  site?: FakeSite;
  clock?: FakeClock;
  /**
   * Defaults to a fresh temp dir (removed after the test). `null` passes no cache dir,
   * so the server resolves it itself from `env` (GAMEUI_CACHE_DIR / OS default);
   * `TestServer.cacheDir` is then "".
   */
  cacheDir?: string | null;
  env?: Record<string, string | undefined>;
  /** Escape hatch for live tests: use this transport instead of the fake site. */
  transport?: SiteTransport;
  /** Use real time instead of the fake clock (live tests). */
  realTime?: boolean;
  /** Test-only tools to register next to the real ones (see image-probe.ts). */
  extraTools?: ServerOptions["extraTools"];
}

export interface TestServer {
  client: Client;
  site: FakeSite;
  clock: FakeClock;
  cacheDir: string;
  env: Record<string, string | undefined>;
  callTool(name: string, args?: Record<string, unknown>): Promise<ToolCallResult>;
  /** A second server over the same site, clock and cache dir (e.g. persistence tests). */
  restart(overrides?: Partial<Pick<TestServerOptions, "env">>): Promise<TestServer>;
  close(): Promise<void>;
}

export async function createTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  const clock = options.clock ?? new FakeClock();
  const site = options.site ?? new FakeSite(clock);
  let ownsCacheDir = false;
  let cacheDir = options.cacheDir ?? undefined;
  if (options.cacheDir === null) {
    cacheDir = "";
  } else if (!cacheDir) {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "gameui-mcp-test-"));
    ownsCacheDir = true;
  }
  const env = options.env ?? {};

  const serverOptions: ServerOptions = {
    transport: options.transport ?? site,
    ...(options.cacheDir === null ? {} : { cacheDir }),
    env,
    ...(options.realTime ? {} : { clock: { now: clock.now }, sleep: clock.sleep }),
    ...(options.extraTools ? { extraTools: options.extraTools } : {}),
  };
  const server = createServer(serverOptions);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  let closed = false;
  // close() only stops the server; the cache dir survives it so restart() after
  // close() still sees the cache. The dir is removed when the test finishes.
  const close = async () => {
    if (closed) return;
    closed = true;
    await client.close();
    await server.close();
  };
  try {
    onTestFinished(async () => {
      await close();
      if (ownsCacheDir) fs.rmSync(cacheDir!, { recursive: true, force: true });
    });
  } catch {
    // called outside a test (e.g. beforeAll): caller must close() and remove cacheDir
  }

  const harness: TestServer = {
    client,
    site,
    clock,
    cacheDir,
    env,
    async callTool(name, args = {}) {
      const missesBefore = site.misses.length;
      const raw = (await client.callTool({ name, arguments: args })) as CallToolResult;
      // A request without fixture or script is a test bug; never let it pass as an
      // expected tool error.
      const missed = site.misses.slice(missesBefore);
      if (missed.length) throw new FakeSiteMiss(missed[0]!);
      const content = raw.content ?? [];
      return {
        raw,
        isError: raw.isError === true,
        text: content
          .filter((c): c is { type: "text"; text: string } => c.type === "text")
          .map((c) => c.text)
          .join("\n"),
        structuredContent: raw.structuredContent,
        images: content
          .filter((c): c is { type: "image"; data: string; mimeType: string } => c.type === "image")
          .map((c) => ({ data: c.data, mimeType: c.mimeType })),
      };
    },
    restart: (overrides = {}) =>
      createTestServer({
        ...options,
        site,
        clock,
        cacheDir: options.cacheDir === null ? null : cacheDir,
        env: overrides.env ?? env,
      }),
    close,
  };
  return harness;
}
