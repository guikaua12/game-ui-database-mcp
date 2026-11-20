import { SiteHttpError } from "../errors.js";
import { RequestScheduler, type Clock, type PolitenessOptions, type Sleep } from "./scheduler.js";
import type { RequestOptions, SiteResponse, SiteTransport } from "./transport.js";

export type { Clock, Sleep } from "./scheduler.js";

export interface FetcherDeps {
  transport: SiteTransport;
  clock: Clock;
  sleep: Sleep;
  /** Override the scheduler's spacing/concurrency/backoff defaults (internal tuning). */
  politeness?: Partial<PolitenessOptions>;
}

/**
 * Single choke point for site access: every site module fetches through here, never
 * through the transport directly. Every transport call goes through the polite
 * `RequestScheduler` (spacing, image concurrency, 429/503 backoff, challenge
 * detection). The cache (#12) belongs in front of the scheduler, so hits skip it.
 *
 * `getPage` returns any non-blocked, non-rate-limited response; `getHtml`/`getJson`/
 * `getBinary` also require HTTP 200.
 */
export class SiteFetcher {
  private readonly scheduler: RequestScheduler;

  constructor(private readonly deps: FetcherDeps) {
    this.scheduler = new RequestScheduler(deps.clock, deps.sleep, deps.politeness);
  }

  getPage(url: string, opts?: RequestOptions): Promise<SiteResponse<string>> {
    return this.scheduler.request(url, () => this.deps.transport.getText(url, opts));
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
    const res = await this.scheduler.request(url, () => this.deps.transport.getBinary(url, opts));
    if (res.status !== 200) throw new SiteHttpError(url, res.status);
    return res;
  }
}
