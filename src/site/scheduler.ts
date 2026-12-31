import { RateLimitedError, SiteBlockedError } from "../errors.js";
import type { SiteResponse } from "./transport.js";

export interface Clock {
  now(): number;
}

export type Sleep = (ms: number) => Promise<void>;

export interface PolitenessOptions {
  /**
   * Minimum quiet time between the END of one page (non-image) request and the START
   * of the next. The spec asks for "about 1 second"; the site answered 429 (no
   * Retry-After) at 1.5 s finish-to-start during fixture recording, while the 3 s used
   * by the recorder and live tests has never been rate-limited.
   */
  pageGapMs: number;
  /** Image (`/uploads/`) requests in flight at once. They skip the page spacing. */
  maxConcurrentImages: number;
  /** Retries after a 429/503 (so `maxRetries + 1` attempts in all). */
  maxRetries: number;
  /** First backoff when a 429/503 has no usable Retry-After; doubles on each retry. */
  backoffBaseMs: number;
  /**
   * Most time one request may spend backing off in total. A Retry-After that would
   * exceed it fails at once instead (keeps tool calls under typical client timeouts).
   */
  maxTotalBackoffMs: number;
}

const MIN_RETRY_DELAY_MS = 1000;

export const DEFAULT_POLITENESS: PolitenessOptions = {
  pageGapMs: 3000,
  maxConcurrentImages: 6,
  maxRetries: 3,
  backoffBaseMs: 5000, // 5 s, 10 s, 20 s
  maxTotalBackoffMs: 45_000,
};

/**
 * Polite access to gameuidatabase.com, wrapped around every transport call by
 * `SiteFetcher`:
 *
 *  - page lane: everything outside `/uploads/` runs one request at a time, with
 *    `pageGapMs` between the end of one request and the start of the next;
 *  - image lane: `/uploads/` requests skip the spacing, at most `maxConcurrentImages`
 *    at once;
 *  - 429/503 are retried up to `maxRetries` times, waiting for Retry-After (seconds or
 *    HTTP date) or else exponential backoff, then fail with `RateLimitedError`. A
 *    page-lane request keeps the lane while it backs off, so queued pages wait too;
 *  - a Cloudflare challenge becomes `SiteBlockedError` and is never retried;
 *  - every other response (including non-200s such as the hex search's 500) is
 *    returned untouched, after exactly one request.
 *
 * Cache hits (#12) must be answered before reaching the scheduler.
 */
export class RequestScheduler {
  private readonly options: PolitenessOptions;
  /** Tail of the page-lane queue; never rejects, so one failure can't jam the lane. */
  private pageTail: Promise<void> = Promise.resolve();
  private lastPageDoneAt: number | undefined;
  private activeImages = 0;
  private readonly imageWaiters: (() => void)[] = [];

  constructor(
    private readonly clock: Clock,
    private readonly sleep: Sleep,
    options: Partial<PolitenessOptions> = {},
  ) {
    this.options = { ...DEFAULT_POLITENESS, ...options };
  }

  /** Send one request politely. Returns any response that is not a challenge or a 429/503. */
  request<B extends string | Buffer>(url: string, send: () => Promise<SiteResponse<B>>): Promise<SiteResponse<B>> {
    if (isImageUrl(url)) return this.inImageLane(() => this.withRetries(url, send));
    return this.inPageLane(() => this.withRetries(url, () => this.spaced(send)));
  }

  private async withRetries<B extends string | Buffer>(
    url: string,
    send: () => Promise<SiteResponse<B>>,
  ): Promise<SiteResponse<B>> {
    let waited = 0;
    for (let attempt = 1; ; attempt++) {
      const res = await send();
      if (isChallenge(res)) throw new SiteBlockedError(url);
      if (res.status !== 429 && res.status !== 503) return res;
      if (attempt > this.options.maxRetries) throw new RateLimitedError(url, res.status, attempt);

      const retryAfter = parseRetryAfter(res.headers["retry-after"], this.clock.now());
      // Never re-request immediately, even on "Retry-After: 0" or a past date.
      const delay = Math.max(MIN_RETRY_DELAY_MS, retryAfter ?? this.options.backoffBaseMs * 2 ** (attempt - 1));
      if (waited + delay > this.options.maxTotalBackoffMs) {
        throw new RateLimitedError(url, res.status, attempt, retryAfter);
      }
      waited += delay;
      await this.sleep(delay);
    }
  }

  private async spaced<T>(send: () => Promise<T>): Promise<T> {
    if (this.lastPageDoneAt !== undefined) {
      const wait = this.lastPageDoneAt + this.options.pageGapMs - this.clock.now();
      if (wait > 0) await this.sleep(wait);
    }
    try {
      return await send();
    } finally {
      this.lastPageDoneAt = this.clock.now();
    }
  }

  private async inPageLane<T>(run: () => Promise<T>): Promise<T> {
    const previous = this.pageTail;
    let release!: () => void;
    this.pageTail = new Promise<void>((resolve) => (release = resolve));
    await previous;
    try {
      return await run();
    } finally {
      release();
    }
  }

  private async inImageLane<T>(run: () => Promise<T>): Promise<T> {
    if (this.activeImages < this.options.maxConcurrentImages) {
      this.activeImages++;
    } else {
      // The releasing request hands its slot over directly (activeImages unchanged).
      await new Promise<void>((resolve) => this.imageWaiters.push(resolve));
    }
    try {
      return await run();
    } finally {
      const next = this.imageWaiters.shift();
      if (next) next();
      else this.activeImages--;
    }
  }
}

/** A site upload (`/uploads/…`, also written `//uploads/…`): the image lane, and the image cache. */
export function isImageUrl(url: string): boolean {
  try {
    // The site writes HUD crops as "//uploads/uxthumbs/...".
    return /^\/+uploads\//.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/** Retry-After as delay-seconds or an HTTP date; undefined when absent or unreadable. */
function parseRetryAfter(value: string | undefined, now: number): number | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const at = Date.parse(v);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

/**
 * A Cloudflare challenge: `cf-mitigated: challenge`, or (on any non-200 status) the
 * challenge page body. `challenge-platform` is NOT a marker: Cloudflare injects a
 * `/cdn-cgi/challenge-platform/` script into every normal page, including the hex
 * search's legitimate HTTP 500.
 */
function isChallenge(res: SiteResponse<string | Buffer>): boolean {
  if (res.headers["cf-mitigated"]?.toLowerCase() === "challenge") return true;
  if (res.status === 200) return false;
  const head = typeof res.body === "string" ? res.body.slice(0, 4096) : res.body.subarray(0, 4096).toString("utf8");
  return /<title>\s*Just a moment\.\.\.\s*<\/title>|_cf_chl_opt/i.test(head);
}
