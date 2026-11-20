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
});
