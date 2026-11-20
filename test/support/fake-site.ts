/**
 * Fake gameuidatabase.com: a SiteTransport for createServer({ transport }).
 *
 *  - Serves recorded fixtures (test/fixtures/site) by URL (path + sorted non-empty params).
 *  - Logs every request verbatim in `requests` (url, kind, headers, fake-clock time,
 *    number of requests in flight), so tests can assert canonical URLs, spacing,
 *    concurrency and cache hits.
 *  - Scripts failures per URL: `enqueue` (one-shot, FIFO, then back to the fixture)
 *    and `always` (sticky override). See `responses` for ready-made 429/503/network
 *    error/challenge responses, and `alter` for changed markup.
 *  - A URL with neither script nor fixture throws `FakeSiteMiss` (a test bug, distinct
 *    from a scripted network error) and is listed in `misses`.
 */
import { NetworkError } from "../../src/errors.js";
import type { RequestOptions, SiteResponse, SiteTransport } from "../../src/site/transport.js";
import type { FakeClock } from "./fake-clock.js";
import { SITE_ORIGIN, fixtureKey, recordedFixtures, syntheticFixture, type Fixture } from "./fixtures.js";

export interface FakeRequest {
  url: string;
  kind: "text" | "binary";
  headers: Record<string, string>;
  /** Fake-clock time when the request started. */
  at: number;
  /** Requests in flight when this one started (including itself). */
  inFlight: number;
}

export type FakeResponse =
  | { status: number; headers?: Record<string, string>; body?: string | Buffer }
  | { networkError: string };

export type FakeResponder = FakeResponse | ((req: FakeRequest) => FakeResponse | Promise<FakeResponse>);

export type UrlMatcher = string | RegExp | ((url: string) => boolean);

export class FakeSiteMiss extends Error {
  constructor(readonly url: string) {
    super(
      `FakeSite: no fixture or script for ${url}. ` +
        `Record it with: npm run fixtures:record -- "${url}"`,
    );
    this.name = "FakeSiteMiss";
  }
}

/** Ready-made scripted responses. */
export const responses = {
  ok: (body: string | Buffer, contentType = "text/html; charset=UTF-8"): FakeResponse => ({
    status: 200,
    headers: { "content-type": contentType },
    body,
  }),
  html: (body: string, status = 200): FakeResponse => ({
    status,
    headers: { "content-type": "text/html; charset=UTF-8" },
    body,
  }),
  json: (value: unknown): FakeResponse => ({
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  }),
  tooManyRequests: (retryAfterSeconds?: number): FakeResponse => ({
    status: 429,
    headers: {
      "content-type": "text/html; charset=UTF-8",
      ...(retryAfterSeconds !== undefined ? { "retry-after": String(retryAfterSeconds) } : {}),
    },
    body: "<html><body>Too Many Requests</body></html>",
  }),
  serviceUnavailable: (retryAfterSeconds?: number): FakeResponse => ({
    status: 503,
    headers: {
      "content-type": "text/html; charset=UTF-8",
      ...(retryAfterSeconds !== undefined ? { "retry-after": String(retryAfterSeconds) } : {}),
    },
    body: "<html><body>Service Unavailable</body></html>",
  }),
  serverError: (status = 500): FakeResponse => ({ status, headers: {}, body: "" }),
  networkError: (code = "ECONNRESET"): FakeResponse => ({ networkError: code }),
  /** Cloudflare managed challenge: 403 + `cf-mitigated: challenge` + "Just a moment..." page. */
  challenge: (): FakeResponse => fixtureResponse(syntheticFixture("cloudflare-challenge")),
  /** Same challenge page without the `cf-mitigated` header (body-only detection). */
  challengeBodyOnly: (): FakeResponse => {
    const fx = syntheticFixture("cloudflare-challenge");
    const { "cf-mitigated": _, ...headers } = fx.meta.headers;
    return { status: 403, headers, body: fx.body };
  },
};

function fixtureResponse(fx: Fixture): FakeResponse {
  return { status: fx.meta.status, headers: { ...fx.meta.headers }, body: fx.body };
}

function matches(matcher: UrlMatcher, url: string): boolean {
  if (typeof matcher === "string") return fixtureKey(matcher) === fixtureKey(url);
  if (matcher instanceof RegExp) return matcher.test(url);
  return matcher(url);
}

export class FakeSite implements SiteTransport {
  readonly requests: FakeRequest[] = [];
  readonly misses: string[] = [];
  private inFlight = 0;
  private readonly queued: { matcher: UrlMatcher; responder: FakeResponder }[] = [];
  private readonly sticky: { matcher: UrlMatcher; responder: FakeResponder }[] = [];

  constructor(private readonly clock?: Pick<FakeClock, "now">) {}

  /** One-shot responses for matching URLs, consumed in order before falling back to fixtures. */
  enqueue(matcher: UrlMatcher, ...responders: FakeResponder[]): this {
    for (const responder of responders) this.queued.push({ matcher, responder });
    return this;
  }

  /** Sticky override for matching URLs (latest registration wins). */
  always(matcher: UrlMatcher, responder: FakeResponder): this {
    this.sticky.unshift({ matcher, responder });
    return this;
  }

  /** Serve the recorded fixture for `url` with its body rewritten (changed markup). */
  alter(url: string, rewrite: (body: string) => string): this {
    const fx = this.fixture(url);
    return this.always(url, { ...fixtureResponse(fx), body: rewrite(fx.body.toString("utf8")) });
  }

  /** The recorded fixture for a URL (throws FakeSiteMiss if none). */
  fixture(url: string): Fixture {
    const fx = recordedFixtures().get(fixtureKey(url));
    if (!fx) throw new FakeSiteMiss(new URL(url, SITE_ORIGIN).toString());
    return fx;
  }

  /** Requests whose URL matches. */
  requestsTo(matcher: UrlMatcher): FakeRequest[] {
    return this.requests.filter((r) => matches(matcher, r.url));
  }

  getText(url: string, opts?: RequestOptions): Promise<SiteResponse<string>> {
    return this.handle(url, "text", opts).then((r) => ({ ...r, body: r.body.toString("utf8") }));
  }

  getBinary(url: string, opts?: RequestOptions): Promise<SiteResponse<Buffer>> {
    return this.handle(url, "binary", opts);
  }

  private async handle(url: string, kind: "text" | "binary", opts?: RequestOptions): Promise<SiteResponse<Buffer>> {
    this.inFlight++;
    const req: FakeRequest = {
      url,
      kind,
      headers: { ...opts?.headers },
      at: this.clock?.now() ?? Date.now(),
      inFlight: this.inFlight,
    };
    this.requests.push(req);
    try {
      await Promise.resolve(); // let concurrent callers overlap like real I/O
      const res = await this.resolve(req);
      if ("networkError" in res) throw new NetworkError(url, res.networkError);
      const body = res.body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.body, "utf8");
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers ?? {})) headers[k.toLowerCase()] = v;
      return { status: res.status, headers, body };
    } finally {
      this.inFlight--;
    }
  }

  private async resolve(req: FakeRequest): Promise<FakeResponse> {
    const qi = this.queued.findIndex((q) => matches(q.matcher, req.url));
    let responder: FakeResponder | undefined;
    if (qi >= 0) {
      responder = this.queued[qi]!.responder;
      this.queued.splice(qi, 1);
    } else {
      responder = this.sticky.find((s) => matches(s.matcher, req.url))?.responder;
    }
    if (responder) return typeof responder === "function" ? responder(req) : responder;
    const fx = recordedFixtures().get(fixtureKey(req.url));
    if (!fx) {
      this.misses.push(req.url);
      throw new FakeSiteMiss(req.url);
    }
    return fixtureResponse(fx);
  }
}
