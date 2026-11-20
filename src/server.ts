import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { resolveCacheSettings } from "./cache/config.js";
import { DiskCache } from "./cache/disk-cache.js";
import type { ServerContext, ServerOptions } from "./context.js";
import { PersistentImageRegistry } from "./images/persistent-registry.js";
import { InMemoryImageRegistry } from "./images/registry.js";
import { SiteFetcher } from "./site/fetcher.js";
import { createHttpsTransport } from "./site/transport.js";
import { liveTaxonomyProvider } from "./taxonomy/provider.js";
import { registerBrowseGamesTool } from "./tools/browse-games.js";
import { registerBrowseScreensTool } from "./tools/browse-screens.js";
import { registerGetGameTool } from "./tools/get-game.js";
import { registerGetScreenshotDetailsTool } from "./tools/get-screenshot-details.js";
import { registerListFiltersTool } from "./tools/list-filters.js";
import { registerSearchTool } from "./tools/search.js";
import { registerViewScreenshotsTool } from "./tools/view-screenshots.js";
import { DEFAULT_USER_AGENT, VERSION } from "./version.js";

export type { ServerOptions } from "./context.js";

const INSTRUCTIONS =
  "Unofficial MCP server for Game UI Database (https://www.gameuidatabase.com/), made with the blessing of " +
  "its creator, Edd Coates. Use it as a visual reference for game UI. Please cite gameuidatabase.com links " +
  "when you use its content, and respect the site: it is for reference only.";

/**
 * Build the MCP server. Every dependency can be injected (tests pass a fake site,
 * fake clock/sleep and a temp cache dir); omitted ones get production defaults.
 */
export function createServer(options: ServerOptions = {}): McpServer {
  const env = options.env ?? process.env;
  const transport =
    options.transport ?? createHttpsTransport({ userAgent: env.GAMEUI_USER_AGENT?.trim() || DEFAULT_USER_AGENT });
  const clock = options.clock ?? { now: () => Date.now() };
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  // Nothing touches the disk until the first cache write.
  const cacheSettings = resolveCacheSettings(env, options.cacheDir);
  const cache = cacheSettings.dir ? new DiskCache({ dir: cacheSettings.dir, clock, maxBytes: cacheSettings.maxBytes }) : null;
  const fetcher = new SiteFetcher({ transport, clock, sleep, cache });
  const ctx: ServerContext = {
    fetcher,
    taxonomy: liveTaxonomyProvider({ fetcher, clock }),
    clock,
    sleep,
    cacheDir: cacheSettings.dir,
    env,
    images: cacheSettings.dir ? PersistentImageRegistry.inCacheDir(cacheSettings.dir) : new InMemoryImageRegistry(),
  };

  const server = new McpServer({ name: "game-ui-database-mcp", version: VERSION }, { instructions: INSTRUCTIONS });

  // One line per tool; each tool lives in its own file under src/tools/.
  registerSearchTool(server, ctx);
  registerGetGameTool(server, ctx);
  registerViewScreenshotsTool(server, ctx);
  registerGetScreenshotDetailsTool(server, ctx);
  registerListFiltersTool(server, ctx);
  registerBrowseScreensTool(server, ctx);
  registerBrowseGamesTool(server, ctx);

  return server;
}
