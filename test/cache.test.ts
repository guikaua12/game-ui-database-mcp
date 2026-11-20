/**
 * Persistent disk cache (ticket #12): repeat calls and restarts are answered from
 * disk, entries expire per data type, failed refetches fall back to stale data,
 * `refresh: true` forces a request, an LRU size cap, `GAMEUI_CACHE=off`, and the
 * image registry survives restarts.
 */
import { describe, expect, it } from "vitest";
import { responses } from "./support/fake-site.js";
import { createTestServer } from "./support/harness.js";

const SITE = "https://www.gameuidatabase.com";
const HADES = `${SITE}/search.php?t=Hades`;
const HADES_GAME = `${SITE}/gameData.php?id=534`;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe("repeat calls", () => {
  it("answers a repeated search from the cache, also after a restart", async () => {
    const h = await createTestServer();

    const first = await h.callTool("search", { query: "Hades" });
    const second = await h.callTool("search", { query: "Hades" });
    const h2 = await h.restart();
    const third = await h2.callTool("search", { query: "Hades" });

    expect(first.isError, first.text).toBe(false);
    expect(second.structuredContent).toEqual(first.structuredContent);
    expect(third.structuredContent).toEqual(first.structuredContent);
    expect(third.text).toBe(first.text);
    expect(h.site.requests.map((r) => r.url)).toEqual([HADES]);
  });

  it("answers a repeated get_game from the cache, also after a restart", async () => {
    const h = await createTestServer();

    const first = await h.callTool("get_game", { gameId: 534 });
    const second = await h.callTool("get_game", { gameId: 534 });
    const h2 = await h.restart();
    const third = await h2.callTool("get_game", { gameId: 534 });

    expect(first.isError, first.text).toBe(false);
    expect(second.structuredContent).toEqual(first.structuredContent);
    expect(third.structuredContent).toEqual(first.structuredContent);
    expect(h.site.requests.map((r) => r.url)).toEqual([HADES_GAME]);
  });

  it("answers a cache hit without waiting for the page spacing", async () => {
    const h = await createTestServer();

    await h.callTool("search", { query: "Hades" });
    await h.callTool("search", { query: "Hades" });

    expect(h.clock.sleeps).toEqual([]);
  });
});

describe("expiry", () => {
  it("refetches a search after 24 hours, not before", async () => {
    const h = await createTestServer();

    await h.callTool("search", { query: "Hades" });
    h.clock.advance(23 * HOUR);
    await h.callTool("search", { query: "Hades" });
    expect(h.site.requests).toHaveLength(1);

    h.clock.advance(2 * HOUR);
    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.stale).toBeUndefined();
    expect(h.site.requests.map((r) => r.url)).toEqual([HADES, HADES]);
  });

  it("keeps a game page for 7 days", async () => {
    const h = await createTestServer();

    await h.callTool("get_game", { gameId: 534 });
    h.clock.advance(6 * DAY);
    await h.callTool("get_game", { gameId: 534 });
    expect(h.site.requests).toHaveLength(1);

    h.clock.advance(2 * DAY);
    await h.callTool("get_game", { gameId: 534 });

    expect(h.site.requests.map((r) => r.url)).toEqual([HADES_GAME, HADES_GAME]);
  });
});

describe("stale fallback", () => {
  const FETCHED_AT = new Date(Date.UTC(2026, 10, 20, 12, 0, 0)).toISOString(); // FakeClock start

  const failures = {
    "a network error": responses.networkError("ECONNRESET"),
    "an HTTP 500": responses.serverError(500),
    "a Cloudflare challenge": responses.challenge(),
    "repeated 429s (rate limited)": responses.tooManyRequests(2),
  };

  for (const [failure, response] of Object.entries(failures)) {
    it(`serves an expired search marked stale when the refetch fails with ${failure}`, async () => {
      const h = await createTestServer();
      const fresh = await h.callTool("search", { query: "Hades" });
      h.clock.advance(25 * HOUR);
      h.site.always(HADES, response);

      const res = await h.callTool("search", { query: "Hades" });

      expect(res.isError, res.text).toBe(false);
      expect(res.structuredContent).toEqual({ ...fresh.structuredContent, stale: true, fetchedAt: FETCHED_AT });
      expect(res.text).toContain(fresh.text);
      expect(res.text).toMatch(/stale/i);
      expect(res.text).toContain(FETCHED_AT);
      expect(h.site.requestsTo(HADES).length).toBeGreaterThan(1);
    });
  }

  it("serves an expired game marked stale when the site is unreachable", async () => {
    const h = await createTestServer();
    const fresh = await h.callTool("get_game", { gameId: 534 });
    h.clock.advance(8 * DAY);
    h.site.always(HADES_GAME, responses.networkError("ETIMEDOUT"));

    const res = await h.callTool("get_game", { gameId: 534 });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent).toEqual({ ...fresh.structuredContent, stale: true, fetchedAt: FETCHED_AT });
    expect(res.text).toMatch(/stale/i);
  });

  it("asks the site again on the next call, and drops the stale marker once it answers", async () => {
    const h = await createTestServer();
    await h.callTool("search", { query: "Hades" });
    h.clock.advance(25 * HOUR);
    h.site.enqueue(HADES, responses.networkError());

    const stale = await h.callTool("search", { query: "Hades" });
    const fresh = await h.callTool("search", { query: "Hades" });
    const cached = await h.callTool("search", { query: "Hades" });

    expect(stale.structuredContent.stale).toBe(true);
    expect(fresh.structuredContent.stale).toBeUndefined();
    expect(fresh.text).not.toMatch(/stale/i);
    expect(cached.structuredContent).toEqual(fresh.structuredContent);
    expect(h.site.requestsTo(HADES)).toHaveLength(3);
  });

  it("reports changed markup as an error instead of hiding it behind stale data", async () => {
    const h = await createTestServer();
    await h.callTool("search", { query: "Hades" });
    h.clock.advance(25 * HOUR);
    h.site.alter(HADES, () => "<html><body>something else entirely</body></html>");

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/changed its markup/);
  });

  it("still fails when there is nothing cached to fall back on", async () => {
    const h = await createTestServer();
    h.site.always(HADES, responses.networkError("ECONNRESET"));

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(true);
    expect(res.text).toContain("ECONNRESET");
  });
});

describe("the hex search's HTTP 500", () => {
  const RED = `${SITE}/search.php?t=ff0000`;

  it("is cached like any other search result", async () => {
    const h = await createTestServer();

    const first = await h.callTool("search", { query: "ff0000" });
    const second = await h.callTool("search", { query: "#ff0000" });

    expect(first.isError, first.text).toBe(false);
    expect(second.structuredContent).toEqual(first.structuredContent);
    expect(h.site.requestsTo(RED)).toHaveLength(1);
  });

  it("is a normal fresh answer after expiry, not a failure that triggers the stale fallback", async () => {
    const h = await createTestServer();
    await h.callTool("search", { query: "ff0000" });
    h.clock.advance(25 * HOUR);

    const res = await h.callTool("search", { query: "ff0000" });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.stale).toBeUndefined();
    expect(res.structuredContent.colours.length).toBeGreaterThan(0);
    expect(h.site.requestsTo(RED)).toHaveLength(2);
  });
});

describe("refresh: true", () => {
  it("makes search ask the site even when the cache is fresh, and stores the new answer", async () => {
    const h = await createTestServer();
    const before = await h.callTool("search", { query: "Hades" });
    // The site's answer has changed since (served: the recorded "inventory" search).
    h.site.always(HADES, responses.html(h.site.fixture(`${SITE}/search.php?t=inventory`).body.toString("utf8")));

    const refreshed = await h.callTool("search", { query: "Hades", refresh: true });
    const after = await h.callTool("search", { query: "Hades" });

    expect(refreshed.isError, refreshed.text).toBe(false);
    expect(refreshed.structuredContent).not.toEqual(before.structuredContent);
    expect(refreshed.structuredContent.screenTypes.length).toBeGreaterThan(0);
    expect(after.structuredContent).toEqual(refreshed.structuredContent);
    expect(h.site.requestsTo(HADES)).toHaveLength(2);
  });

  it("makes get_game ask the site even when the cache is fresh", async () => {
    const h = await createTestServer();
    await h.callTool("get_game", { gameId: 534 });

    const res = await h.callTool("get_game", { gameId: 534, refresh: true });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requestsTo(HADES_GAME)).toHaveLength(2);
  });

  it("reports a failed refresh as an error rather than falling back to cached data", async () => {
    const h = await createTestServer();
    await h.callTool("search", { query: "Hades" });
    h.site.always(HADES, responses.networkError("ECONNRESET"));

    const res = await h.callTool("search", { query: "Hades", refresh: true });

    expect(res.isError).toBe(true);
    expect(res.text).toContain("ECONNRESET");
  });
});
