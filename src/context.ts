import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Clock, SiteFetcher, Sleep } from "./site/fetcher.js";
import type { ImageRegistry } from "./images/registry.js";
import type { SiteTransport } from "./site/transport.js";
import type { TaxonomyProvider } from "./taxonomy/provider.js";

export type Env = Record<string, string | undefined>;

/** Dependencies `createServer` accepts; anything omitted gets the production default. */
export interface ServerOptions {
  /** Site transport (production: node:https with the honest User-Agent). */
  transport?: SiteTransport;
  clock?: Clock;
  sleep?: Sleep;
  /** Cache directory (production: GAMEUI_CACHE_DIR or the OS cache dir). */
  cacheDir?: string;
  /** Environment variables (production: process.env). */
  env?: Env;
  /**
   * TEST-ONLY: register extra tools next to the real ones. Exists so the scheduler's
   * image lane can be exercised before a real image tool exists (test/support/image-probe.ts);
   * remove it when #4's `view_screenshots` takes over those tests.
   */
  extraTools?: (server: McpServer, ctx: ServerContext) => void;
}

/** What every tool registration receives. Tools reach the site only via `fetcher`. */
export interface ServerContext {
  fetcher: SiteFetcher;
  /** Filter taxonomy and resolver (bundled snapshot; #13 adds the live refresh). */
  taxonomy: TaxonomyProvider;
  clock: Clock;
  sleep: Sleep;
  cacheDir: string | undefined;
  env: Env;
  /** Image ID -> URLs, size, game, screen types; fed by every game page / listing parsed. */
  images: ImageRegistry;
}
