import { describe, expect, it } from "vitest";
import type { FakeResponse } from "./support/fake-site.js";
import { createTestServer, type TestServer } from "./support/harness.js";

const SITE = "https://www.gameuidatabase.com";
const CHAIN = `${SITE}/?set=1&scrn=71&tag=9,15`;
const INVENTORY_BROWSE = {
  dimension: "screen_type",
  id: 71,
  name: "Browse",
  path: "Stats and Resources › Resource Management › Inventory › Browse",
};
const RPG = { dimension: "genre", id: 9, name: "RPG", path: "RPG" };
const ACTION = { dimension: "genre", id: 15, name: "Action", path: "Action" };

/** A recorded real listing body, served under another (canonical) URL the test asserts on. */
function fixtureAsResponse(h: TestServer, url: string): FakeResponse {
  const fx = h.site.fixture(url);
  return { status: fx.meta.status, headers: { ...fx.meta.headers }, body: fx.body.toString("utf8") };
}

describe("browse_screens", () => {
  it("lists the Inventory: Browse screens: total, 50 items with image URLs and their game", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_screens", { screenType: "Inventory: Browse" });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=1&scrn=71`]);
    const out = res.structuredContent;
    expect(out.total).toBe(1280);
    expect(out.items).toHaveLength(50);
    for (const item of out.items) {
      expect(item).toMatchObject({
        imageId: expect.any(Number),
        gameId: expect.any(Number),
        gameName: expect.any(String),
        thumbUrl: expect.stringMatching(/^https:\/\/www\.gameuidatabase\.com\/uploads\/.+_thumb\.jpg$/),
        imageUrl: expect.stringMatching(/^https:\/\/www\.gameuidatabase\.com\/uploads\//),
        isVideo: expect.any(Boolean),
        permalink: `${SITE}/gameData.php?id=${item.gameId}&autoload=${item.imageId}`,
      });
    }
    expect(out.appliedFilters).toEqual([INVENTORY_BROWSE]);
    expect(out.siteUrl).toBe(`${SITE}/?set=1&scrn=71`);
    expect(res.text).toContain("1280 matches");
  });

  it("sends the same canonical request for two tags in either order and echoes both", async () => {
    // Cache off: with it, the second call would be a cache hit and send nothing.
    const h = await createTestServer({ env: { GAMEUI_CACHE: "off" } });

    const a = await h.callTool("browse_screens", { screenType: 71, tags: ["Action", "RPG"] });
    const b = await h.callTool("browse_screens", { screenType: "Inventory: Browse", tags: [9, "action"] });

    expect(a.isError, a.text).toBe(false);
    expect(b.isError, b.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([CHAIN, CHAIN]);
    for (const res of [a, b]) {
      expect(res.structuredContent.total).toBe(107);
      expect(res.structuredContent.items).toHaveLength(50);
      expect(res.structuredContent.appliedFilters).toEqual([INVENTORY_BROWSE, RPG, ACTION]);
      expect(res.structuredContent.siteUrl).toBe(CHAIN);
    }
    expect(a.structuredContent.items).toEqual(b.structuredContent.items);
  });

  it("returns a listed screenshot's game, URLs and size", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] });

    expect(res.structuredContent.items[0]).toEqual({
      imageId: 9822,
      gameId: 302,
      gameName: "Ashen",
      thumbUrl: `${SITE}/uploads/Ashen08302020-084024-44349_thumb.jpg`,
      imageUrl: `${SITE}/uploads/Ashen08302020-084024-44349.jpg`,
      width: 1920,
      height: 1080,
      isVideo: false,
      permalink: `${SITE}/gameData.php?id=302&autoload=9822`,
    });
    expect(res.text).toContain("9822: Ashen [gameId 302]");
  });

  it("returns a listed video's poster (without the site's doubled slash) and its MP4", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] });

    const poster = `${SITE}/uploads/video/Cat-Quest-III09042024-082245-12223_17.78719_thumb.jpg`;
    expect(res.structuredContent.items).toContainEqual({
      imageId: 81261,
      gameId: 1940,
      gameName: "Cat Quest III",
      thumbUrl: poster,
      imageUrl: poster,
      width: 1920,
      height: 1080,
      isVideo: true,
      videoUrl: `${SITE}/uploads/video/Cat-Quest-III09042024-082245-12223.mp4`,
      permalink: `${SITE}/gameData.php?id=1940&autoload=81261`,
    });
    expect(res.text).toContain("81261 [video]: Cat Quest III");
  });

  it("hands its image IDs straight to view_screenshots", async () => {
    const h = await createTestServer();

    await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] });
    const res = await h.callTool("view_screenshots", { images: [9822] });

    expect(res.isError, res.text).toBe(false);
    expect(res.images).toHaveLength(1);
    expect(res.text).toContain("Ashen");
    expect(h.site.requests.at(-1)!.url).toBe(`${SITE}/uploads/Ashen08302020-084024-44349_thumb.jpg`);
  });

  it("is needed before view_screenshots knows a listed image ID", async () => {
    const h = await createTestServer();

    const res = await h.callTool("view_screenshots", { images: [9822] });

    expect(res.isError).toBe(true);
    expect(h.site.requests).toEqual([]);
  });

  it("rejects two screen types (the site filters by one)", async () => {
    const h = await createTestServer();

    for (const screenType of [["Inventory: Browse", "Pause"], [71, 44], "71,44"]) {
      const res = await h.callTool("browse_screens", { screenType });

      expect(res.isError).toBe(true);
      expect(res.text).toMatch(/ONE screen type, got 2/);
    }
    expect(h.site.requests).toEqual([]);
  });

  it("accepts a one-element screen type list", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_screens", { screenType: ["Inventory: Browse"] });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=1&scrn=71`]);
  });

  it("reports ambiguous and unknown filter names without asking the site", async () => {
    const h = await createTestServer();

    const ambiguous = await h.callTool("browse_screens", { screenType: "Browse" });
    const unknown = await h.callTool("browse_screens", { tags: ["Nonexistentgenre"] });

    expect(ambiguous.isError).toBe(true);
    expect(ambiguous.text).toMatch(/ambiguous/);
    expect(ambiguous.text).toContain("Inventory › Browse (screen_type 71)");
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toMatch(/No tag filter matches "Nonexistentgenre"/);
    expect(h.site.requests).toEqual([]);
  });

  it("puts every filter in the site's canonical parameter order (no redirect hop)", async () => {
    const h = await createTestServer();
    // The site's order, read from its own 301s: set, scrn, sort, vid, plat, series, tag, hex, text.
    const canonical = `${SITE}/?set=1&scrn=71&sort=3&vid=1&plat=1&series=167&tag=9,15&text=game%20over`;
    h.site.always(canonical, fixtureAsResponse(h, CHAIN));

    const res = await h.callTool("browse_screens", {
      text: "game over",
      series: 167,
      tags: [15, 9],
      platform: "PC & Console",
      videosFirst: true,
      sort: "Z-A",
      screenType: 71,
    });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([canonical]);
    expect(res.structuredContent.siteUrl).toBe(canonical);
    expect(res.structuredContent.appliedFilters).toEqual([
      INVENTORY_BROWSE,
      RPG,
      ACTION,
      { dimension: "platform", id: 1, name: "PC & Console", path: "PC & Console" },
      { dimension: "series", id: 167, name: "Hades" },
      { dimension: "text", name: "game over" },
      { dimension: "videos_first", id: 1, name: "Videos first" },
      { dimension: "sort", id: 3, name: "Z-A", path: "Z-A" },
    ]);
  });

  it("returns an empty listing (not an error) when nothing matches the screenshot text", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_screens", { screenType: 71, text: "qxzjvwk zzqj" });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=1&scrn=71&text=qxzjvwk%20zzqj`]);
    expect(res.structuredContent).toMatchObject({ total: 0, items: [] });
    expect(res.structuredContent.appliedFilters).toContainEqual({ dimension: "text", name: "qxzjvwk zzqj" });
    expect(res.text).toContain("0 matches");
  });

  it("follows the site's redirect to its canonical listing URL once", async () => {
    const h = await createTestServer();
    const sent = `${SITE}/?set=1&scrn=71&text=Respawn`;
    const canonical = `${SITE}/?set=1&scrn=71&text=respawn`;
    h.site.enqueue(sent, { status: 301, headers: { location: "/?set=1&scrn=71&text=respawn" } });
    h.site.always(canonical, fixtureAsResponse(h, CHAIN));

    const res = await h.callTool("browse_screens", { screenType: 71, text: "Respawn" });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([sent, canonical]);
    expect(res.structuredContent.total).toBe(107);
  });

  it("never follows a redirect to /index.php (always challenged)", async () => {
    const h = await createTestServer();
    h.site.enqueue(`${SITE}/?set=1&scrn=71`, { status: 302, headers: { location: "index.php" } });

    const res = await h.callTool("browse_screens", { screenType: 71 });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/HTTP 302/);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=1&scrn=71`]);
  });

  it("reports changed markup as a parse error", async () => {
    const h = await createTestServer();
    h.site.alter(`${SITE}/?set=1&scrn=71`, (body) => body.replace(/var totalimages/g, "var renamed"));

    const res = await h.callTool("browse_screens", { screenType: 71 });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/changed its markup/);
  });
});

describe("browse_games", () => {
  it("lists the games of a genre with their logos", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_games", { tags: ["Roguelike"] });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=0&tag=13`]);
    const out = res.structuredContent;
    expect(out.total).toBe(37);
    expect(out.items).toHaveLength(37);
    expect(out.items).toContainEqual({
      gameId: 534,
      name: "Hades",
      logoUrl: `${SITE}/uploads/logo/Hades_Logo_01242021-122446.jpg`,
      url: `${SITE}/gameData.php?id=534`,
    });
    for (const game of out.items) expect(game.logoUrl).toMatch(/^https:\/\/www\.gameuidatabase\.com\/uploads\/logo\//);
    expect(out.appliedFilters).toEqual([{ dimension: "genre", id: 13, name: "Roguelike", path: "Roguelike" }]);
    expect(out.siteUrl).toBe(`${SITE}/?set=0&tag=13`);
    expect(res.text).toContain("Hades [gameId 534]");
  });

  it("lists every game with no filter", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_games", {});

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=0`]);
    expect(res.structuredContent.total).toBe(2002);
    expect(res.structuredContent.items).toHaveLength(50);
    expect(res.structuredContent.appliedFilters).toEqual([]);
  });

  it("resolves a series name with the site's search, and sorts by newest release", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_games", { series: "Hades", sort: "Newest Release" });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/search.php?t=Hades`, `${SITE}/?set=0&sort=2&series=167`]);
    expect(res.structuredContent.items).toEqual([
      {
        gameId: 2192,
        name: "Hades II",
        year: 2025,
        logoUrl: `${SITE}/uploads/logo/HadesII_Logo_10022025-043533.jpg`,
        url: `${SITE}/gameData.php?id=2192`,
      },
      {
        gameId: 534,
        name: "Hades",
        year: 2018,
        logoUrl: `${SITE}/uploads/logo/Hades_Logo_01242021-122446.jpg`,
        url: `${SITE}/gameData.php?id=534`,
      },
    ]);
    expect(res.text).toContain("Hades II (2025) [gameId 2192]");
    expect(res.structuredContent.appliedFilters).toEqual([
      { dimension: "series", id: 167, name: "Hades" },
      { dimension: "sort", id: 2, name: "Release Date (Newest)", path: "Release Date (Newest)" },
    ]);
  });

  it("takes a series ID as is (named from the listing page) and sorts by oldest release", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_games", { series: 167, sort: 4 });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=0&sort=4&series=167`]);
    expect(res.structuredContent.items.map((g: { name: string; year: number }) => [g.name, g.year])).toEqual([
      ["Hades", 2018],
      ["Hades II", 2025],
    ]);
    expect(res.structuredContent.appliedFilters[0]).toEqual({ dimension: "series", id: 167, name: "Hades" });
  });

  it("reports a series name the site's search does not know", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_games", { series: "qxzjvwk" });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/No series matches "qxzjvwk"/);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/search.php?t=qxzjvwk`]);
  });

  it("does not send sort=0 (A-Z is the site's default order) but echoes it", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_games", { sort: "A-Z" });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=0`]);
    expect(res.structuredContent.appliedFilters).toEqual([{ dimension: "sort", id: 0, name: "A-Z", path: "A-Z" }]);
  });

  it("rejects two screen types too", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_games", { screenType: [71, 44] });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/ONE screen type/);
    expect(h.site.requests).toEqual([]);
  });
});

describe("listing requests", () => {
  it("never go to /index.php", async () => {
    const h = await createTestServer();

    await h.callTool("browse_screens", { screenType: "Inventory: Browse" });
    await h.callTool("browse_screens", { screenType: 71, tags: [15, 9] });
    await h.callTool("browse_games", {});
    await h.callTool("browse_games", { tags: [13] });
    await h.callTool("browse_games", { series: "Hades", sort: 2 });

    expect(h.site.requests).toHaveLength(6);
    for (const r of h.site.requests) {
      expect(r.url).not.toMatch(/index\.php/);
      expect(r.url).toMatch(/^https:\/\/www\.gameuidatabase\.com\/(\?set=[01]|search\.php\?)/);
    }
  });
});
