import { SiteBlockedError } from "../errors.js";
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
}

export const DEFAULT_POLITENESS: PolitenessOptions = {
  pageGapMs: 3000,
  maxConcurrentImages: 6,
};

/**
 * Polite access to gameuidatabase.com, wrapped around every transport call by
 * `SiteFetcher`:
 *
 *  - page lane: everything outside `/uploads/` runs one request at a time, with
 *    `pageGapMs` between the end of one request and the start of the next;
 *  - image lane: `/uploads/` requests skip the spacing, at most `maxConcurrentImages`
 *    at once;
 *  - a Cloudflare challenge becomes `SiteBlockedError` and is never retried.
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

  /** Send one request politely. Returns any response that is not a challenge. */
  async request<B extends string | Buffer>(url: string, send: () => Promise<SiteResponse<B>>): Promise<SiteResponse<B>> {
    const res = isImageUrl(url) ? await this.inImageLane(send) : await this.inPageLane(send);
    if (isChallenge(res)) throw new SiteBlockedError(url);
    return res;
  }

  private async inPageLane<T>(send: () => Promise<T>): Promise<T> {
    const previous = this.pageTail;
    let release!: () => void;
    this.pageTail = new Promise<void>((resolve) => (release = resolve));
    await previous;
    try {
      if (this.lastPageDoneAt !== undefined) {
        const wait = this.lastPageDoneAt + this.options.pageGapMs - this.clock.now();
        if (wait > 0) await this.sleep(wait);
      }
      try {
        return await send();
      } finally {
        this.lastPageDoneAt = this.clock.now();
      }
    } finally {
      release();
    }
  }

  private async inImageLane<T>(send: () => Promise<T>): Promise<T> {
    if (this.activeImages < this.options.maxConcurrentImages) {
      this.activeImages++;
    } else {
      // The releasing request hands its slot over directly (activeImages unchanged).
      await new Promise<void>((resolve) => this.imageWaiters.push(resolve));
    }
    try {
      return await send();
    } finally {
      const next = this.imageWaiters.shift();
      if (next) next();
      else this.activeImages--;
    }
  }
}

function isImageUrl(url: string): boolean {
  try {
    return new URL(url).pathname.startsWith("/uploads/");
  } catch {
    return false;
  }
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
