/**
 * Persistent disk cache (ticket #12): repeat calls and restarts are answered from
 * disk, entries expire per data type, failed refetches fall back to stale data,
 * `refresh: true` forces a request, an LRU size cap, `GAMEUI_CACHE=off`, and the
 * image registry survives restarts.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { responses } from "./support/fake-site.js";
import { createTestServer, type TestServer } from "./support/harness.js";
import { IMAGE_LOOKUP_TOOL, IMAGE_PROBE_TOOL, registerImageProbeTool } from "./support/image-probe.js";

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

describe("cache location and GAMEUI_CACHE=off", () => {
  function tempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gameui-mcp-cachedir-"));
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
  }

  it("GAMEUI_CACHE=off asks the site every time and writes nothing to disk", async () => {
    const h = await createTestServer({ env: { GAMEUI_CACHE: "off" } });

    await h.callTool("search", { query: "Hades" });
    await h.callTool("search", { query: "Hades" });
    await h.callTool("get_game", { gameId: 534 });
    const again = await h.callTool("get_game", { gameId: 534 });
    const h2 = await h.restart({ env: {} });
    await h2.callTool("search", { query: "Hades" });

    expect(again.isError, again.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([HADES, HADES, HADES_GAME, HADES_GAME, HADES]);
    expect(fs.readdirSync(h.cacheDir).length).toBeGreaterThan(0); // the cache-on restart wrote
  });

  it("GAMEUI_CACHE=off leaves the cache directory empty", async () => {
    const h = await createTestServer({ env: { GAMEUI_CACHE: "off" } });

    await h.callTool("search", { query: "Hades" });
    await h.callTool("get_game", { gameId: 534 });

    expect(fs.readdirSync(h.cacheDir)).toEqual([]);
  });

  it("keeps the cache in GAMEUI_CACHE_DIR across restarts", async () => {
    const dir = path.join(tempDir(), "nested", "cache");
    const h = await createTestServer({ cacheDir: null, env: { GAMEUI_CACHE_DIR: dir } });

    await h.callTool("search", { query: "Hades" });
    const h2 = await h.restart();
    const res = await h2.callTool("search", { query: "Hades" });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests).toHaveLength(1);
    expect(fs.readdirSync(dir).length).toBeGreaterThan(0);
  });

  it("treats unreadable cache files as misses", async () => {
    const h = await createTestServer();
    await h.callTool("search", { query: "Hades" });
    const fresh = await h.callTool("get_game", { gameId: 534 });
    const corrupt = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) corrupt(file);
        else fs.writeFileSync(file, "{ not json");
      }
    };
    corrupt(h.cacheDir);

    const search = await h.callTool("search", { query: "Hades" });
    const game = await h.callTool("get_game", { gameId: 534 });

    expect(search.isError, search.text).toBe(false);
    expect(game.structuredContent).toEqual(fresh.structuredContent);
    expect(h.site.requests.map((r) => r.url)).toEqual([HADES, HADES_GAME, HADES, HADES_GAME]);
  });

  it.runIf(process.platform === "win32")("defaults to %LOCALAPPDATA%\\game-ui-database-mcp\\Cache", async () => {
    const localAppData = tempDir();
    const h = await createTestServer({ cacheDir: null, env: { LOCALAPPDATA: localAppData } });

    await h.callTool("search", { query: "Hades" });
    await (await h.restart()).callTool("search", { query: "Hades" });

    expect(h.site.requests).toHaveLength(1);
    expect(fs.readdirSync(path.join(localAppData, "game-ui-database-mcp", "Cache")).length).toBeGreaterThan(0);
  });

  it.runIf(process.platform === "linux")("defaults to $XDG_CACHE_HOME/game-ui-database-mcp", async () => {
    const xdg = tempDir();
    const h = await createTestServer({ cacheDir: null, env: { XDG_CACHE_HOME: xdg } });

    await h.callTool("search", { query: "Hades" });
    await (await h.restart()).callTool("search", { query: "Hades" });

    expect(h.site.requests).toHaveLength(1);
    expect(fs.readdirSync(path.join(xdg, "game-ui-database-mcp")).length).toBeGreaterThan(0);
  });
});

describe("concurrent calls", () => {
  it("sends one request for identical calls made at the same time", async () => {
    const h = await createTestServer();

    const [a, b] = await Promise.all([
      h.callTool("search", { query: "Hades" }),
      h.callTool("search", { query: "Hades" }),
    ]);

    expect(b.structuredContent).toEqual(a.structuredContent);
    expect(h.site.requests).toHaveLength(1);
  });
});

/** Images go through the test-only image probe until #4's view_screenshots exists. */
describe("images", () => {
  const THUMB = `${SITE}/uploads/Hades01242021-120214-69013_thumb.jpg`;
  const probe = (n: number) => `${SITE}/uploads/Probe${n}_thumb.jpg`;

  async function serverServingThumbs(env: Record<string, string> = {}) {
    const h = await createTestServer({ extraTools: registerImageProbeTool, env });
    const bytes = h.site.fixture(THUMB).body;
    h.site.always(/\/uploads\/Probe\d_thumb\.jpg$/, responses.ok(bytes, "image/jpeg"));
    return { h, size: bytes.length };
  }

  it("downloads an image once, also across a restart, and again after 30 days", async () => {
    const { h, size } = await serverServingThumbs();

    const first = await h.callTool(IMAGE_PROBE_TOOL, { urls: [probe(0)] });
    h.clock.advance(29 * DAY);
    const h2 = await h.restart();
    const second = await h2.callTool(IMAGE_PROBE_TOOL, { urls: [probe(0)] });
    expect(h.site.requests).toHaveLength(1);
    h.clock.advance(2 * DAY);
    const third = await h2.callTool(IMAGE_PROBE_TOOL, { urls: [probe(0)] });

    for (const res of [first, second, third]) expect(res.structuredContent.bytes).toEqual([size]);
    expect(h.site.requests).toHaveLength(2);
  });

  it("serves an expired image marked stale when the site is unreachable", async () => {
    const { h, size } = await serverServingThumbs();
    await h.callTool(IMAGE_PROBE_TOOL, { urls: [probe(0)] });
    h.clock.advance(31 * DAY);
    h.site.always(probe(0), responses.networkError("ECONNREFUSED"));

    const res = await h.callTool(IMAGE_PROBE_TOOL, { urls: [probe(0)] });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent).toMatchObject({ bytes: [size], stale: true });
  });

  it("removes the least recently used entries first once GAMEUI_CACHE_MAX_MB is exceeded", async () => {
    // Room for two thumbnails (plus their small sidecars), not three.
    const bytes = (await serverServingThumbs()).size;
    const { h } = await serverServingThumbs({ GAMEUI_CACHE_MAX_MB: String((2.5 * bytes) / (1024 * 1024)) });
    const fetch = (n: number) => h.callTool(IMAGE_PROBE_TOOL, { urls: [probe(n)] });

    await fetch(0);
    await fetch(1);
    await fetch(0); // hit: image 0 is now more recently used than image 1
    await fetch(2); // over the cap: image 1 goes, not image 0
    expect(h.site.requests.map((r) => r.url)).toEqual([probe(0), probe(1), probe(2)]);

    await fetch(0);
    await fetch(2);
    expect(h.site.requests).toHaveLength(3);
    await fetch(1);
    expect(h.site.requests.map((r) => r.url)).toEqual([probe(0), probe(1), probe(2), probe(1)]);
  });

  it("GAMEUI_CACHE=off downloads every time and writes nothing", async () => {
    const { h } = await serverServingThumbs({ GAMEUI_CACHE: "off" });

    await h.callTool(IMAGE_PROBE_TOOL, { urls: [probe(0)] });
    await h.callTool(IMAGE_PROBE_TOOL, { urls: [probe(0)] });

    expect(h.site.requests).toHaveLength(2);
    expect(fs.readdirSync(h.cacheDir)).toEqual([]);
  });
});

/**
 * Registry lookups go through the test-only lookup probe until #4's view_screenshots
 * exists ("an image ID from a previous server instance works in view_screenshots").
 */
describe("image registry", () => {
  const lookup = (h: TestServer, imageIds: number[]) => h.callTool(IMAGE_LOOKUP_TOOL, { imageIds });

  it("resolves image IDs seen by a previous server instance, without asking the site", async () => {
    const h = await createTestServer({ extraTools: registerImageProbeTool });
    const game = await h.callTool("get_game", { gameId: 534 });
    const screen = game.structuredContent.sections[0].screens[0];

    const h2 = await h.restart();
    const res = await lookup(h2, [screen.imageId, 1]);

    expect(res.structuredContent.images).toEqual([
      {
        imageId: screen.imageId,
        gameId: 534,
        gameName: "Hades",
        thumbUrl: screen.thumbUrl,
        imageUrl: screen.imageUrl,
        width: screen.width,
        height: screen.height,
        isVideo: false,
        screenTypes: screen.screenTypes,
      },
      null,
    ]);
    expect(h.site.requests).toHaveLength(1);
  });

  it("sees images recorded meanwhile by another server sharing the cache folder", async () => {
    const a = await createTestServer({ extraTools: registerImageProbeTool });
    const b = await a.restart(); // running at the same time as `a`
    expect((await lookup(b, [19649])).structuredContent.images).toEqual([null]);

    await a.callTool("get_game", { gameId: 534 });

    expect((await lookup(b, [19649])).structuredContent.images[0]).toMatchObject({ imageId: 19649, gameId: 534 });
  });

  it("is kept in memory only with GAMEUI_CACHE=off", async () => {
    const h = await createTestServer({ extraTools: registerImageProbeTool, env: { GAMEUI_CACHE: "off" } });
    await h.callTool("get_game", { gameId: 534 });
    expect((await lookup(h, [19649])).structuredContent.images[0]).toMatchObject({ imageId: 19649 });

    const h2 = await h.restart();

    expect((await lookup(h2, [19649])).structuredContent.images).toEqual([null]);
    expect(fs.readdirSync(h.cacheDir)).toEqual([]);
  });

  it("is not removed by the size cap", async () => {
    const h = await createTestServer({ extraTools: registerImageProbeTool, env: { GAMEUI_CACHE_MAX_MB: "0.001" } });
    await h.callTool("get_game", { gameId: 534 });
    await h.callTool("search", { query: "Hades" });

    const res = await lookup(await h.restart(), [19649]);

    expect(res.structuredContent.images[0]).toMatchObject({ imageId: 19649, gameId: 534 });
  });
});
