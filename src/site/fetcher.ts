import { SiteBlockedError, SiteHttpError } from "../errors.js";
import type { RequestOptions, SiteResponse, SiteTransport } from "./transport.js";

export interface Clock {
  now(): number;
}

export type Sleep = (ms: number) => Promise<void>;

export interface FetcherDeps {
  transport: SiteTransport;
  clock: Clock;
  sleep: Sleep;
}

/**
 * Single choke point for site access: every site module fetches through here, never
 * through the transport directly. The polite scheduler (spacing, 429/503 backoff) and
 * the cache wrap this layer.
 *
 * `getPage` returns any non-blocked response; `getHtml`/`getJson`/`getBinary` also
 * require HTTP 200.
 */
export class SiteFetcher {
  constructor(private readonly deps: FetcherDeps) {}

  async getPage(url: string, opts?: RequestOptions): Promise<SiteResponse<string>> {
    const res = await this.deps.transport.getText(url, opts);
    if (isChallenge(res)) throw new SiteBlockedError(url);
    return res;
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
    const res = await this.deps.transport.getBinary(url, opts);
    if (isChallenge(res)) throw new SiteBlockedError(url);
    if (res.status !== 200) throw new SiteHttpError(url, res.status);
    return res;
  }
}

function isChallenge(res: SiteResponse<string | Buffer>): boolean {
  if (res.headers["cf-mitigated"]?.toLowerCase() === "challenge") return true;
  if (res.status !== 403) return false;
  const head = (typeof res.body === "string" ? res.body : res.body.subarray(0, 4096).toString("utf8")).slice(0, 4096);
  return /<title>\s*Just a moment\.\.\.\s*<\/title>|_cf_chl_opt|challenge-platform/i.test(head);
}
