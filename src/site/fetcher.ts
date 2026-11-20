import type { CacheType, DiskCache } from "../cache/disk-cache.js";
import { NetworkError, RateLimitedError, SiteBlockedError, SiteHttpError } from "../errors.js";
import { RequestScheduler, type Clock, type PolitenessOptions, type Sleep } from "./scheduler.js";
import type { RequestOptions, SiteResponse, SiteTransport } from "./transport.js";

export type { Clock, Sleep } from "./scheduler.js";
export type { CacheType } from "../cache/disk-cache.js";

export interface FetcherDeps {
  transport: SiteTransport;
  clock: Clock;
  sleep: Sleep;
  /** Persistent cache; `null`/omitted = no caching (`GAMEUI_CACHE=off`). */
  cache?: DiskCache | null;
  /** Override the scheduler's spacing/concurrency/backoff defaults (internal tuning). */
  politeness?: Partial<PolitenessOptions>;
}

/** Per-call options, see `SiteFetcher.forCall`. */
export interface CallOptions {
  /** Skip cache reads (still write the fresh result). The tools' `refresh: true`. */
  refresh?: boolean;
}

export interface StaleInfo {
  /** When the served (expired) data was fetched, ms since epoch. */
  fetchedAt: number;
  /** Why the refetch failed. */
  reason: string;
}

/** Failures that mean "the site can't answer right now", as opposed to a real answer. */
function isSiteUnavailable(err: unknown): err is Error {
  return (
    err instanceof NetworkError ||
    err instanceof SiteBlockedError ||
    err instanceof RateLimitedError ||
    (err instanceof SiteHttpError && err.status >= 500)
  );
}

/** State shared by the server-wide fetcher and every per-call view of it. */
interface FetcherCore {
  transport: SiteTransport;
  clock: Clock;
  scheduler: RequestScheduler;
  cache: DiskCache | null;
}

/**
 * Single choke point for site access: every site module fetches through here, never
 * through the transport directly.
 *
 *  - `cached(type, key, load)` answers from the persistent cache when it can, BEFORE
 *    the scheduler: hits never reach it. On a miss `load` runs (it fetches through
 *    this fetcher and parses) and its result is stored.
 *  - Every transport call goes through the polite `RequestScheduler` (spacing, image
 *    concurrency, 429/503 backoff, challenge detection).
 *  - `getPage` returns any non-blocked, non-rate-limited response; `getHtml`/`getJson`/
 *    `getBinary` also require HTTP 200. `getBinary` caches images by itself.
 *
 * Tool handlers pass `ctx.fetcher.forCall({ refresh })` to the site modules and read
 * `stale` afterwards.
 */
export class SiteFetcher {
  private readonly core: FetcherCore;
  private readonly refresh: boolean;
  private staleServed: StaleInfo | undefined;

  constructor(deps: FetcherDeps);
  /** @internal per-call view, see `forCall`. */
  constructor(deps: FetcherDeps | FetcherCore, call?: CallOptions);
  constructor(deps: FetcherDeps | FetcherCore, call: CallOptions = {}) {
    this.core =
      "scheduler" in deps
        ? deps
        : {
            transport: deps.transport,
            clock: deps.clock,
            scheduler: new RequestScheduler(deps.clock, deps.sleep, deps.politeness),
            cache: deps.cache ?? null,
          };
    this.refresh = call.refresh === true;
  }

  /** A view of this fetcher for one tool call: same scheduler and cache, its own options. */
  forCall(options: CallOptions = {}): SiteFetcher {
    return new SiteFetcher(this.core, options);
  }

  /**
   * Set when this call served expired cached data because the refetch failed (oldest
   * such entry if several). Tools report it as `stale: true` (`cachedToolResult`).
   */
  get stale(): StaleInfo | undefined {
    return this.staleServed;
  }

  /**
   * Answer from the cache when a fresh entry exists (no request at all); otherwise run
   * `load` (fetch through this fetcher + parse) and store what it returns. `key`
   * identifies the request (normally its canonical URL); `type` picks the expiry
   * (`CACHE_TTL_MS`). Only values `load` returns are cached; whatever it throws
   * (unknown game, changed markup, ...) is not.
   *
   * Stale fallback: when an expired entry exists and `load` fails with a network error,
   * an HTTP 5xx, a Cloudflare challenge or `RateLimitedError` (429/503 retries
   * exhausted: the site is up but asked us to back off, and old data beats more
   * requests), the expired value is returned and `stale` is set. `refresh` skips cache
   * reads entirely, so a refresh that fails reports the error.
   */
  async cached<T>(type: CacheType, key: string, load: () => Promise<T>): Promise<T> {
    const cache = this.core.cache;
    if (!cache) return load();
    const hit = this.refresh ? undefined : cache.get<T>(type, key);
    if (hit && !hit.expired) return hit.value;
    let value: T;
    try {
      value = await load();
    } catch (err) {
      if (!hit || !isSiteUnavailable(err)) throw err;
      this.markStale(hit.fetchedAt, err.message);
      return hit.value;
    }
    cache.put(type, key, value);
    return value;
  }

  private markStale(fetchedAt: number, reason: string): void {
    if (!this.staleServed || fetchedAt < this.staleServed.fetchedAt) this.staleServed = { fetchedAt, reason };
  }

  getPage(url: string, opts?: RequestOptions): Promise<SiteResponse<string>> {
    return this.core.scheduler.request(url, () => this.core.transport.getText(url, opts));
  }

  async getHtml(url: string, opts?: RequestOptions): Promise<string> {
    const res = await this.getPage(url, opts);
    if (res.status !== 200) throw new SiteHttpError(url, res.status);
    return res.body;
  }

  async getJson<T = unknown>(url: string, opts?: RequestOptions): Promise<T> {
    return JSON.parse(await this.getHtml(url, opts)) as T;
  }

  async getBinary(url: string, opts?: RequestOptions): Promise<SiteResponse<Buffer>> {
    const res = await this.core.scheduler.request(url, () => this.core.transport.getBinary(url, opts));
    if (res.status !== 200) throw new SiteHttpError(url, res.status);
    return res;
  }
}
