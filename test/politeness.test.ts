/**
 * Politeness towards gameuidatabase.com (ticket #11): page requests spaced and
 * serialised, images concurrent, 429/503 backoff, Cloudflare challenges reported.
 *
 * Spacing assertions use ">= 1000 ms" (the spec's "about 1 second"), never the
 * scheduler's actual default, which is deliberately larger.
 */
import { describe, expect, it } from "vitest";
import type { FakeRequest } from "./support/fake-site.js";
import { responses } from "./support/fake-site.js";
import { createTestServer } from "./support/harness.js";
import { IMAGE_PROBE_TOOL, registerImageProbeTool } from "./support/image-probe.js";

const SITE = "https://www.gameuidatabase.com";
const HADES = `${SITE}/search.php?t=Hades`;
const INVENTORY = `${SITE}/search.php?t=inventory`;

const startTimes = (reqs: FakeRequest[]) => reqs.map((r) => r.at);
const maxInFlight = (reqs: FakeRequest[]) => Math.max(...reqs.map((r) => r.inFlight));

describe("page request spacing", () => {
  it("sends two quick HTML tool calls one at a time, at least 1 second apart", async () => {
    const h = await createTestServer();

    const [a, b] = await Promise.all([
      h.callTool("search", { query: "Hades" }),
      h.callTool("search", { query: "inventory" }),
    ]);

    expect(a.isError).toBe(false);
    expect(b.isError).toBe(false);
    const reqs = h.site.requests;
    expect(reqs.map((r) => r.url).sort()).toEqual([HADES, INVENTORY]);
    expect(maxInFlight(reqs)).toBe(1);
    expect(reqs[1]!.at - reqs[0]!.at).toBeGreaterThanOrEqual(1000);
  });

  it("keeps spacing (and keeps working) after a page request fails", async () => {
    const h = await createTestServer();
    h.site.enqueue(HADES, responses.networkError("ECONNRESET"));

    const [a, b] = await Promise.all([
      h.callTool("search", { query: "Hades" }),
      h.callTool("search", { query: "inventory" }),
    ]);

    expect(a.isError).toBe(true);
    expect(a.text).toContain("ECONNRESET");
    expect(b.isError).toBe(false);
    const [first, second] = h.site.requests;
    expect(second!.at - first!.at).toBeGreaterThanOrEqual(1000);
  });
});

describe("429 / 503 backoff", () => {
  it("retries a 429 after its Retry-After delay, then succeeds", async () => {
    const h = await createTestServer();
    h.site.enqueue(HADES, responses.tooManyRequests(7));

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(false);
    expect(res.structuredContent.games[0].name).toBe("Hades");
    const [first, retry] = h.site.requestsTo(HADES);
    expect(h.site.requests).toHaveLength(2);
    expect(retry!.at - first!.at).toBeGreaterThanOrEqual(7000);
    expect(h.clock.sleeps).toContain(7000);
  });

  it("accepts Retry-After as an HTTP date", async () => {
    const h = await createTestServer();
    const retryAt = new Date(h.clock.now() + 9000).toUTCString();
    h.site.enqueue(HADES, { status: 429, headers: { "retry-after": retryAt }, body: "slow down" });

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(false);
    const [first, retry] = h.site.requestsTo(HADES);
    expect(retry!.at - first!.at).toBeGreaterThanOrEqual(9000);
  });

  it("backs off exponentially on a 429 without Retry-After", async () => {
    const h = await createTestServer();
    h.site.enqueue(HADES, responses.tooManyRequests(), responses.tooManyRequests(), responses.tooManyRequests());

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(false);
    const at = startTimes(h.site.requestsTo(HADES));
    expect(at).toHaveLength(4);
    const waits = at.slice(1).map((t, i) => t - at[i]!);
    expect(waits[0]).toBeGreaterThanOrEqual(1000);
    expect(waits[1]).toBe(2 * waits[0]!);
    expect(waits[2]).toBe(2 * waits[1]!);
  });

  it("returns the rate-limited error after four 429s in a row", async () => {
    const h = await createTestServer();
    h.site.always(HADES, responses.tooManyRequests(2));

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/rate-limit/i);
    expect(res.text).toContain("HTTP 429");
    expect(res.text).toContain(HADES);
    expect(h.site.requests).toHaveLength(4);
  });

  it("retries a 503 the same way", async () => {
    const h = await createTestServer();
    h.site.enqueue(HADES, responses.serviceUnavailable(), responses.serviceUnavailable(4));

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(false);
    expect(h.site.requests).toHaveLength(3);
  });

  it("gives up at once, naming the wait, when Retry-After is too long to wait for", async () => {
    const h = await createTestServer();
    h.site.enqueue(HADES, responses.tooManyRequests(600));

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/rate-limit/i);
    expect(res.text).toContain("600");
    expect(h.site.requests).toHaveLength(1);
    expect(h.clock.sleeps).toEqual([]);
  });

  it("gives up once its own backoff would take too long, without blaming Retry-After", async () => {
    const h = await createTestServer();
    h.site.enqueue(HADES, responses.tooManyRequests(30), responses.tooManyRequests(), responses.tooManyRequests());

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/rate-limit/i);
    expect(res.text).not.toMatch(/asked to wait/);
    expect(h.site.requests).toHaveLength(3);
  });

  it("never re-requests immediately, even on Retry-After: 0", async () => {
    const h = await createTestServer();
    h.site.enqueue(HADES, responses.tooManyRequests(0));

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(false);
    const [first, retry] = h.site.requestsTo(HADES);
    expect(retry!.at - first!.at).toBeGreaterThanOrEqual(1000);
  });

  it("holds back other page requests while backing off", async () => {
    const h = await createTestServer();
    h.site.enqueue(HADES, responses.tooManyRequests(10));

    await Promise.all([h.callTool("search", { query: "Hades" }), h.callTool("search", { query: "inventory" })]);

    const [, hadesRetry] = h.site.requestsTo(HADES);
    const [inventory] = h.site.requestsTo(INVENTORY);
    expect(inventory!.at - hadesRetry!.at).toBeGreaterThanOrEqual(1000);
    expect(maxInFlight(h.site.requests)).toBe(1);
  });

  it("does not retry the hex search's HTTP 500", async () => {
    const h = await createTestServer();

    const res = await h.callTool("search", { query: "ff0000" });

    expect(res.isError).toBe(false);
    expect(h.site.requests).toHaveLength(1);
    expect(h.clock.sleeps).toEqual([]);
  });
});

describe("image requests", () => {
  // Real recorded thumbnail bytes, served under 8 distinct /uploads/ URLs.
  const THUMB = `${SITE}/uploads/Hades01242021-120214-69013_thumb.jpg`;
  const thumbs = Array.from({ length: 8 }, (_, i) => `${SITE}/uploads/Probe${i}_thumb.jpg`);

  async function serverServingThumbs() {
    const h = await createTestServer({ extraTools: registerImageProbeTool });
    const bytes = h.site.fixture(THUMB).body;
    h.site.always(/\/uploads\/Probe\d_thumb\.jpg$/, responses.ok(bytes, "image/jpeg"));
    return { h, size: bytes.length };
  }

  it("fetches 8 thumbnails concurrently (up to 6 at once) without page spacing", async () => {
    const { h, size } = await serverServingThumbs();

    const res = await h.callTool(IMAGE_PROBE_TOOL, { urls: thumbs });

    expect(res.isError).toBe(false);
    expect(res.structuredContent.bytes).toEqual(Array(8).fill(size));
    const reqs = h.site.requests;
    expect(reqs.map((r) => r.url).sort()).toEqual([...thumbs].sort());
    expect(new Set(startTimes(reqs)).size).toBe(1);
    expect(h.clock.sleeps).toEqual([]);
    expect(maxInFlight(reqs)).toBe(6);
  });

  it("does not wait for a page request's spacing", async () => {
    const { h } = await serverServingThumbs();

    await h.callTool("search", { query: "Hades" });
    const res = await h.callTool(IMAGE_PROBE_TOOL, { urls: thumbs.slice(0, 2) });

    expect(res.isError).toBe(false);
    expect(h.site.requests).toHaveLength(3);
    expect(h.clock.sleeps).toEqual([]);
    expect(new Set(startTimes(h.site.requests)).size).toBe(1);
  });

  it("retries a rate-limited image too", async () => {
    const { h } = await serverServingThumbs();
    h.site.enqueue(thumbs[0]!, responses.tooManyRequests(2));

    const res = await h.callTool(IMAGE_PROBE_TOOL, { urls: thumbs.slice(0, 1) });

    expect(res.isError).toBe(false);
    expect(h.site.requests).toHaveLength(2);
    expect(h.clock.sleeps).toEqual([2000]);
  });
});

/**
 * A Cloudflare challenge is an explicit "blocked" error, sent once and never retried.
 * Every site-backed tool must surface it: later tickets add their tool to `TOOLS`.
 * (A tool that can legitimately answer without the site, e.g. from a bundled
 * snapshot, is exempt.)
 */
describe("Cloudflare challenge", () => {
  const BLOCKED = /gameuidatabase\.com blocked this client \(Cloudflare challenge\)/;
  const TOOLS: { tool: string; args: Record<string, unknown> }[] = [
    { tool: "search", args: { query: "Hades" } },
    { tool: "get_game", args: { gameId: 534 } },
    { tool: "browse_screens", args: { screenType: 71 } },
    { tool: "browse_games", args: { tags: [13] } },
  ];

  const variants = {
    "403 + cf-mitigated header": responses.challenge(),
    "challenge page body only": responses.challengeBodyOnly(),
    "challenge page body on a 503": { ...responses.challengeBodyOnly(), status: 503 },
  };

  for (const { tool, args } of TOOLS) {
    for (const [variant, response] of Object.entries(variants)) {
      it(`${tool}: ${variant} -> blocked-site error, one request, no retry`, async () => {
        const h = await createTestServer();
        h.site.always(() => true, response);

        const res = await h.callTool(tool, args);

        expect(res.isError).toBe(true);
        expect(res.text).toMatch(BLOCKED);
        expect(res.text).toMatch(/not an empty result/);
        expect(h.site.requests).toHaveLength(1);
        expect(h.clock.sleeps).toEqual([]);
      });
    }
  }

  it("stops retrying a 429 as soon as the site answers with a challenge", async () => {
    const h = await createTestServer();
    h.site.enqueue(HADES, responses.tooManyRequests(2), responses.challenge());

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(BLOCKED);
    expect(h.site.requests).toHaveLength(2);
  });

  it("is reported for image requests too", async () => {
    const h = await createTestServer({ extraTools: registerImageProbeTool });
    h.site.always(() => true, responses.challenge());

    const res = await h.callTool(IMAGE_PROBE_TOOL, { urls: [`${SITE}/uploads/Probe0_thumb.jpg`] });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(BLOCKED);
    expect(h.site.requests).toHaveLength(1);
  });
});
