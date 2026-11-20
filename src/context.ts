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
}

/** What every tool registration receives. Tools reach the site only via `fetcher`. */
export interface ServerContext {
  fetcher: SiteFetcher;
  /** Filter taxonomy and resolver: the bundled snapshot plus the homepage menus, refreshed every 7 days. */
  taxonomy: TaxonomyProvider;
  clock: Clock;
  sleep: Sleep;
  /** Resolved cache directory; `undefined` when the cache is off (`GAMEUI_CACHE=off`). */
  cacheDir: string | undefined;
  env: Env;
  /** Image ID -> URLs, size, game, screen types; fed by every game page / listing parsed. */
  images: ImageRegistry;
}
