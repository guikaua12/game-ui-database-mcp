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

const SITE = "https://www.gameuidatabase.com";
const HADES = `${SITE}/search.php?t=Hades`;
const HADES_GAME = `${SITE}/gameData.php?id=534`;
/** get_game's default fetches: the game page, then its HUD and video tabs. */
const HADES_GAME_PAGES = [HADES_GAME, `${SITE}/gameData_HUD.php?id=534&t=`, `${SITE}/gameData_video.php?id=534&t=`];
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
    expect(h.site.requests.map((r) => r.url)).toEqual(HADES_GAME_PAGES);
  });

  it("caches every get_game tab, videos included, across a restart", async () => {
    const h = await createTestServer();

    const first = await h.callTool("get_game", { gameId: 75 });
    const again = await (await h.restart()).callTool("get_game", { gameId: 75 });

    expect(first.isError, first.text).toBe(false);
    expect(first.structuredContent.videos.length).toBeGreaterThan(0);
    expect(first.structuredContent.hud.length).toBeGreaterThan(0);
    expect(again.structuredContent).toEqual(first.structuredContent);
    expect(again.text).toBe(first.text);
    expect(h.site.requests).toHaveLength(3);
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
    expect(h.site.requests).toHaveLength(3);

    h.clock.advance(2 * DAY);
    await h.callTool("get_game", { gameId: 534 });

    // By now the bundled taxonomy may be due for its own refresh from the homepage (#13).
    const gamePages = h.site.requests.map((r) => r.url).filter((url) => url !== `${SITE}/`);
    expect(gamePages).toEqual([...HADES_GAME_PAGES, ...HADES_GAME_PAGES]);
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

  it("marks get_game stale when only one of its tabs had to come from the expired cache", async () => {
    const h = await createTestServer();
    const fresh = await h.callTool("get_game", { gameId: 534 });
    h.clock.advance(8 * DAY);
    h.site.always(HADES_GAME_PAGES[2]!, responses.serviceUnavailable());

    const res = await h.callTool("get_game", { gameId: 534 });

    expect(res.isError, res.text).toBe(false);
    // fetchedAt: when that tab was fetched (a few page gaps after the game page).
    expect(res.structuredContent).toEqual({ ...fresh.structuredContent, stale: true, fetchedAt: expect.any(String) });
    expect(Date.parse(res.structuredContent.fetchedAt)).toBeLessThan(h.clock.now() - 7 * DAY);
    expect(h.site.requestsTo(HADES_GAME)).toHaveLength(2);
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
    expect(h.site.requests.map((r) => r.url)).toEqual([
      HADES,
      HADES,
      ...HADES_GAME_PAGES,
      ...HADES_GAME_PAGES,
      HADES,
    ]);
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
    expect(h.site.requests.map((r) => r.url)).toEqual([HADES, ...HADES_GAME_PAGES, HADES, ...HADES_GAME_PAGES]);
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

describe("images (view_screenshots)", () => {
  const THUMB = `${SITE}/uploads/Hades01242021-120214-69013_thumb.jpg`;
  const probe = (n: number) => `${SITE}/uploads/Probe${n}_thumb.jpg`;
  const view = (h: TestServer, images: (number | string)[]) => h.callTool("view_screenshots", { images });
  const sizes = (res: { images: { data: string }[] }) => res.images.map((i) => Buffer.from(i.data, "base64").length);

  /** Real recorded thumbnail bytes, served under distinct /uploads/ URLs. */
  async function serverServingThumbs(env: Record<string, string> = {}) {
    const h = await createTestServer({ env });
    const bytes = h.site.fixture(THUMB).body;
    h.site.always(/\/uploads\/Probe\d_thumb\.jpg$/, responses.ok(bytes, "image/jpeg"));
    return { h, size: bytes.length };
  }

  it("downloads an image once, also across a restart, and again after 30 days", async () => {
    const { h, size } = await serverServingThumbs();

    const first = await view(h, [probe(0)]);
    h.clock.advance(29 * DAY);
    const h2 = await h.restart();
    const second = await view(h2, [probe(0)]);
    expect(h.site.requests).toHaveLength(1);
    h.clock.advance(2 * DAY);
    const third = await view(h2, [probe(0)]);

    for (const res of [first, second, third]) {
      expect(res.isError, res.text).toBe(false);
      expect(sizes(res)).toEqual([size]);
      expect(res.images[0]!.mimeType).toBe("image/jpeg");
    }
    expect(h.site.requests).toHaveLength(2);
  });

  it("serves an expired image marked stale when the site is unreachable", async () => {
    const { h, size } = await serverServingThumbs();
    await view(h, [probe(0)]);
    h.clock.advance(31 * DAY);
    h.site.always(probe(0), responses.networkError("ECONNREFUSED"));

    const res = await view(h, [probe(0)]);

    expect(res.isError, res.text).toBe(false);
    expect(sizes(res)).toEqual([size]);
    expect(res.structuredContent).toMatchObject({ stale: true });
    expect(res.text).toMatch(/stale/i);
  });

  it("caches HUD crops written with a double slash (//uploads/...) under the same entry", async () => {
    const h = await createTestServer();
    h.site.always(/\/uploads\/uxthumbs\/Crop_thumb\.jpg$/, responses.ok(h.site.fixture(THUMB).body, "image/jpeg"));

    const first = await view(h, [`${SITE}//uploads/uxthumbs/Crop_thumb.jpg`]);
    const second = await view(h, [`${SITE}//uploads/uxthumbs/Crop_thumb.jpg`]);
    const single = await view(h, [`${SITE}/uploads/uxthumbs/Crop_thumb.jpg`]);

    for (const res of [first, second, single]) expect(res.isError, res.text).toBe(false);
    expect(h.site.requests).toHaveLength(1);
  });

  it("does not keep a non-image answer", async () => {
    const h = await createTestServer();
    h.site.enqueue(probe(0), responses.html("<html><body>not an image</body></html>"));
    h.site.always(probe(0), responses.ok(h.site.fixture(THUMB).body, "image/jpeg"));

    const bad = await view(h, [probe(0)]);
    const good = await view(h, [probe(0)]);

    expect(bad.isError).toBe(true);
    expect(good.isError, good.text).toBe(false);
    expect(h.site.requests).toHaveLength(2);
  });

  it("removes the least recently used entries first once GAMEUI_CACHE_MAX_MB is exceeded", async () => {
    // Room for two thumbnails (plus their small sidecars), not three.
    const bytes = (await serverServingThumbs()).size;
    const { h } = await serverServingThumbs({ GAMEUI_CACHE_MAX_MB: String((2.5 * bytes) / (1024 * 1024)) });
    const fetch = (n: number) => view(h, [probe(n)]);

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

    await view(h, [probe(0)]);
    await view(h, [probe(0)]);

    expect(h.site.requests).toHaveLength(2);
    expect(fs.readdirSync(h.cacheDir)).toEqual([]);
  });
});

describe("image registry", () => {
  const view = (h: TestServer, images: number[]) => h.callTool("view_screenshots", { images });
  const UNKNOWN = /never seen|not seen|unknown|has not seen/i;

  it("lets view_screenshots resolve an image ID seen by a previous server instance", async () => {
    const h = await createTestServer();
    const game = await h.callTool("get_game", { gameId: 534 });
    const screen = game.structuredContent.sections[0].screens[0];

    const h2 = await h.restart();
    const res = await view(h2, [screen.imageId]);

    expect(res.isError, res.text).toBe(false);
    expect(res.images).toHaveLength(1);
    expect(res.structuredContent.images[0]).toMatchObject({
      imageId: screen.imageId,
      gameId: 534,
      gameName: "Hades",
      url: screen.thumbUrl,
      screenTypes: screen.screenTypes,
      permalink: screen.permalink,
    });
    // The game page was not fetched again: the ID came from the registry on disk.
    expect(h.site.requests.map((r) => r.url)).toEqual([...HADES_GAME_PAGES, screen.thumbUrl]);
  });

  it("sees images recorded meanwhile by another server sharing the cache folder", async () => {
    const a = await createTestServer();
    const b = await a.restart(); // running at the same time as `a`
    const before = await view(b, [19649]);
    expect(before.isError).toBe(true);
    expect(before.text).toMatch(UNKNOWN);

    await a.callTool("get_game", { gameId: 534 });
    const after = await view(b, [19649]);

    expect(after.isError, after.text).toBe(false);
    expect(after.structuredContent.images[0]).toMatchObject({ imageId: 19649, gameId: 534 });
  });

  it("is kept in memory only with GAMEUI_CACHE=off", async () => {
    const h = await createTestServer({ env: { GAMEUI_CACHE: "off" } });
    await h.callTool("get_game", { gameId: 534 });
    expect((await view(h, [19649])).isError).toBe(false);

    const res = await view(await h.restart(), [19649]);

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(UNKNOWN);
    expect(fs.readdirSync(h.cacheDir)).toEqual([]);
  });

  it("is not removed by the size cap", async () => {
    const h = await createTestServer({ env: { GAMEUI_CACHE_MAX_MB: "0.001" } });
    await h.callTool("get_game", { gameId: 534 });
    await h.callTool("search", { query: "Hades" });

    const res = await view(await h.restart(), [19649]);

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.images[0]).toMatchObject({ imageId: 19649, gameId: 534 });
  });
});

describe("browse_screens / browse_games", () => {
  const LISTING = `${SITE}/?set=1&scrn=71&tag=9,15`;
  const args = { screenType: 71, tags: [9, 15] };

  it("are cached for 24 hours, honour refresh: true and fall back to stale data", async () => {
    const h = await createTestServer();

    const first = await h.callTool("browse_screens", args);
    const cached = await (await h.restart()).callTool("browse_screens", args);
    expect(h.site.requestsTo(LISTING)).toHaveLength(1);
    await h.callTool("browse_screens", { ...args, refresh: true });
    expect(h.site.requestsTo(LISTING)).toHaveLength(2);
    h.clock.advance(25 * HOUR);
    h.site.always(LISTING, responses.networkError("ECONNRESET"));
    const stale = await h.callTool("browse_screens", args);

    expect(first.isError, first.text).toBe(false);
    expect(cached.structuredContent).toEqual(first.structuredContent);
    expect(stale.isError, stale.text).toBe(false);
    expect(stale.structuredContent).toMatchObject({ ...first.structuredContent, stale: true });
  });
});

describe("get_screenshot_details", () => {
  const INSPECTOR = `${SITE}/galleryscript/inspector.php?id=19649`;

  it("is cached for 24 hours, honours refresh: true and falls back to stale data", async () => {
    const h = await createTestServer();

    const first = await h.callTool("get_screenshot_details", { imageId: 19649 });
    const cached = await (await h.restart()).callTool("get_screenshot_details", { imageId: 19649 });
    expect(h.site.requestsTo(INSPECTOR)).toHaveLength(1);
    await h.callTool("get_screenshot_details", { imageId: 19649, refresh: true });
    expect(h.site.requestsTo(INSPECTOR)).toHaveLength(2);
    h.clock.advance(25 * HOUR);
    h.site.always(INSPECTOR, responses.serverError(502));
    const stale = await h.callTool("get_screenshot_details", { imageId: 19649 });

    expect(first.isError, first.text).toBe(false);
    expect(cached.structuredContent).toEqual(first.structuredContent);
    expect(stale.isError, stale.text).toBe(false);
    expect(stale.structuredContent).toMatchObject({ ...first.structuredContent, stale: true });
    expect(h.site.requestsTo(INSPECTOR)).toHaveLength(3);
  });
});
