import type { CacheEntry, CacheType, DiskCache } from "../cache/disk-cache.js";
import { NetworkError, RateLimitedError, SiteBlockedError, SiteHttpError } from "../errors.js";
import { RequestScheduler, isImageUrl, type Clock, type PolitenessOptions, type Sleep } from "./scheduler.js";
import type { RequestOptions, SiteResponse, SiteTransport } from "./transport.js";
import { SITE_ORIGIN } from "./urls.js";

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

function isSiteImage(url: string): boolean {
  try {
    return new URL(url).origin === SITE_ORIGIN && isImageUrl(url);
  } catch {
    return false;
  }
}

/** Cache key of an upload: "//uploads/x" (as the site writes HUD crops) and "/uploads/x" are one file. */
function imageCacheKey(url: string): string {
  const u = new URL(url);
  u.pathname = u.pathname.replace(/^\/{2,}/, "/");
  return u.toString();
}

/** Response headers worth keeping with a cached image. */
function cacheableHeaders(headers: Record<string, string>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const name of ["content-type", "last-modified", "etag"]) {
    if (headers[name] !== undefined) kept[name] = headers[name];
  }
  return kept;
}

/** State shared by the server-wide fetcher and every per-call view of it. */
interface FetcherCore {
  transport: SiteTransport;
  clock: Clock;
  scheduler: RequestScheduler;
  cache: DiskCache | null;
  /** Loads in progress by cache key: identical concurrent calls share one request. */
  inFlight: Map<string, Promise<unknown>>;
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
            inFlight: new Map(),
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
  cached<T>(type: CacheType, key: string, load: () => Promise<T>): Promise<T> {
    const cache = this.core.cache;
    return this.withCache(
      type,
      key,
      () => cache?.get<T>(type, key),
      async () => {
        const value = await load();
        // `undefined` (e.g. "no such image") is an answer, not data: nothing to keep.
        if (value !== undefined) cache?.put(type, key, value);
        return value;
      },
    );
  }

  /** Fresh hit, else one shared load per key, else (load failed for lack of a site) stale. */
  private async withCache<T>(
    type: CacheType,
    key: string,
    read: () => CacheEntry<T> | undefined,
    loadAndStore: () => Promise<T>,
  ): Promise<T> {
    const hit = this.refresh ? undefined : read();
    if (hit && !hit.expired) return hit.value;

    const flightKey = JSON.stringify([type, key]);
    let flight = this.core.inFlight.get(flightKey) as Promise<T> | undefined;
    if (!flight) {
      flight = loadAndStore().finally(() => this.core.inFlight.delete(flightKey));
      this.core.inFlight.set(flightKey, flight);
    }
    try {
      return await flight;
    } catch (err) {
      if (!hit || !isSiteUnavailable(err)) throw err;
      this.markStale(hit.fetchedAt, err.message);
      return hit.value;
    }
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

  /**
   * A binary file, HTTP 200 only. Site images (`/uploads/` answers with an `image/*`
   * content type) are cached by URL for 30 days (`image`), with the same refresh and
   * stale rules as `cached`.
   */
  async getBinary(url: string, opts?: RequestOptions): Promise<SiteResponse<Buffer>> {
    const fetch = async () => {
      const res = await this.core.scheduler.request(url, () => this.core.transport.getBinary(url, opts));
      if (res.status !== 200) throw new SiteHttpError(url, res.status);
      return res;
    };
    const cache = this.core.cache;
    if (!isSiteImage(url)) return fetch();
    const key = imageCacheKey(url);
    return this.withCache(
      "image",
      key,
      () => cache?.getBinary("image", key),
      async () => {
        const res = await fetch();
        // Only real images: a page served under /uploads/ must not stick for 30 days.
        if (res.headers["content-type"]?.toLowerCase().startsWith("image/")) {
          cache?.putBinary("image", key, { status: res.status, headers: cacheableHeaders(res.headers), body: res.body });
        }
        return res;
      },
    );
  }
}
