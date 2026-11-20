import { describe, expect, it } from "vitest";
import { responses } from "./support/fake-site.js";
import { createTestServer } from "./support/harness.js";

const SITE = "https://www.gameuidatabase.com";
const CHAIN = `${SITE}/?set=1&scrn=71&tag=9,15`;
const CHAIN_NEXT = (curr: number) => `${SITE}/queryScreens.php?set=1&scrn=71&tag=9,15&curr=${curr}`;

const imageIds = (res: { structuredContent: any }): number[] =>
  res.structuredContent.items.map((s: { imageId: number }) => s.imageId);

describe("browse_screens pagination", () => {
  it("follows nextCursor through queryScreens.php to the end of the list, without repeats", async () => {
    const h = await createTestServer();

    const p1 = await h.callTool("browse_screens", { screenType: 71, tags: ["RPG", "Action"] });
    const p2 = await h.callTool("browse_screens", { cursor: p1.structuredContent.nextCursor });
    const p3 = await h.callTool("browse_screens", { cursor: p2.structuredContent.nextCursor });

    for (const res of [p1, p2, p3]) expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([CHAIN, CHAIN_NEXT(50), CHAIN_NEXT(100)]);
    expect(imageIds(p1)).toHaveLength(50);
    expect(imageIds(p2)).toHaveLength(50);
    expect(imageIds(p3)).toHaveLength(7);
    const all = [...imageIds(p1), ...imageIds(p2), ...imageIds(p3)];
    expect(new Set(all).size).toBe(107);
    expect(p1.structuredContent.nextCursor).toEqual(expect.any(String));
    expect(p2.structuredContent.nextCursor).toEqual(expect.any(String));
    expect(p3.structuredContent.nextCursor).toBeNull();
  });

  it("keeps the page-1 total and applied filters on later pages, and says where it is in the text", async () => {
    const h = await createTestServer();

    const p1 = await h.callTool("browse_screens", { screenType: "Inventory: Browse", tags: ["RPG", "Action"] });
    const p2 = await h.callTool("browse_screens", { cursor: p1.structuredContent.nextCursor });
    const p3 = await h.callTool("browse_screens", { cursor: p2.structuredContent.nextCursor });

    expect(p2.structuredContent.total).toBe(107);
    expect(p2.structuredContent.appliedFilters).toEqual(p1.structuredContent.appliedFilters);
    expect(p2.structuredContent.siteUrl).toBe(CHAIN);
    expect(p1.text).toContain("107 matches, showing 1-50.");
    expect(p1.text).toContain(`cursor "${p1.structuredContent.nextCursor}"`);
    expect(p2.text).toContain("107 matches, showing 51-100.");
    expect(p2.text).toContain("Browse [screen_type 71], RPG [genre 9], Action [genre 15]");
    expect(p3.text).toContain("107 matches, showing 101-107.");
    expect(p3.text).toContain("End of the list.");
  });

  it("carries every filter (sort, videos first, platform, series, tags, text) to the next page", async () => {
    const h = await createTestServer();
    const query = "set=1&scrn=71&sort=3&vid=1&plat=1&series=167&tag=9,15&text=game%20over";
    // Recorded chain bodies, served under this query's canonical URLs.
    for (const [url, recorded] of [
      [`${SITE}/?${query}`, CHAIN],
      [`${SITE}/queryScreens.php?${query}&curr=50`, CHAIN_NEXT(50)],
    ] as const) {
      const fx = h.site.fixture(recorded);
      h.site.always(url, { status: fx.meta.status, headers: { ...fx.meta.headers }, body: fx.body.toString("utf8") });
    }

    const p1 = await h.callTool("browse_screens", {
      screenType: 71,
      tags: [15, 9],
      platform: "PC & Console",
      series: 167,
      text: "game over",
      videosFirst: true,
      sort: "Z-A",
    });
    const p2 = await h.callTool("browse_screens", { cursor: p1.structuredContent.nextCursor });

    expect(p2.isError, p2.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?${query}`, `${SITE}/queryScreens.php?${query}&curr=50`]);
    expect(p2.structuredContent.appliedFilters).toEqual(p1.structuredContent.appliedFilters);
    expect(p2.structuredContent.appliedFilters).toContainEqual({ dimension: "series", id: 167, name: "Hades" });
    expect(p2.structuredContent.appliedFilters).toContainEqual({ dimension: "sort", id: 3, name: "Z-A", path: "Z-A" });
    expect(p2.structuredContent.siteUrl).toBe(`${SITE}/?${query}`);
  });

  it("ignores filter arguments passed along with a cursor (the cursor carries the query)", async () => {
    const h = await createTestServer();

    const p1 = await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] });
    const p2 = await h.callTool("browse_screens", { cursor: p1.structuredContent.nextCursor, screenType: 44, tags: [13] });

    expect(p2.isError, p2.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([CHAIN, CHAIN_NEXT(50)]);
  });

  it("returns a page-2 screen's game and URLs, and hands its image ID to view_screenshots", async () => {
    const h = await createTestServer();
    const thumb = `${SITE}/uploads/The-Outer-Worlds07202020-102034-79960_thumb.jpg`;
    // Serve a recorded thumbnail's real bytes under this screen's thumbnail URL.
    h.site.always(thumb, responses.ok(h.site.fixture(`${SITE}/uploads/Ashen08302020-084024-44349_thumb.jpg`).body, "image/jpeg"));

    const p1 = await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] });
    const p3 = await h.callTool("browse_screens", {
      cursor: (await h.callTool("browse_screens", { cursor: p1.structuredContent.nextCursor })).structuredContent.nextCursor,
    });
    const view = await h.callTool("view_screenshots", { images: [9101] });

    expect(p3.structuredContent.items[0]).toEqual({
      imageId: 9101,
      gameId: 288,
      gameName: "The Outer Worlds",
      thumbUrl: `${SITE}/uploads/The-Outer-Worlds07202020-102034-79960_thumb.jpg`,
      imageUrl: `${SITE}/uploads/The-Outer-Worlds07202020-102034-79960.jpg`,
      width: 1920,
      height: 1080,
      isVideo: false,
      permalink: `${SITE}/gameData.php?id=288&autoload=9101`,
    });
    expect(view.isError, view.text).toBe(false);
    expect(view.images).toHaveLength(1);
    expect(view.text).toContain("The Outer Worlds");
    expect(h.site.requests.at(-1)!.url).toBe(thumb);
  });
});

describe("browse_games pagination", () => {
  it("follows nextCursor from page 1 to the next 50 games, without repeats", async () => {
    const h = await createTestServer();

    const p1 = await h.callTool("browse_games", {});
    const p2 = await h.callTool("browse_games", { cursor: p1.structuredContent.nextCursor });

    expect(p2.isError, p2.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=0`, `${SITE}/queryScreens.php?set=0&curr=50`]);
    const ids1 = p1.structuredContent.items.map((g: { gameId: number }) => g.gameId);
    const ids2 = p2.structuredContent.items.map((g: { gameId: number }) => g.gameId);
    expect(ids2).toHaveLength(50);
    expect(new Set([...ids1, ...ids2]).size).toBe(100);
    expect(p2.structuredContent.items[0]).toEqual({
      gameId: 1707,
      name: "American Fugitive",
      logoUrl: `${SITE}/uploads/logo/AmericanFugitive_Logo_03192023-075055.jpg`,
      url: `${SITE}/gameData.php?id=1707`,
    });
    expect(p2.structuredContent.total).toBe(2002);
    expect(p2.structuredContent.nextCursor).toEqual(expect.any(String));
    expect(p2.text).toContain("2002 matches, showing 51-100.");
  });

  it("has no cursor when page 1 holds the whole list", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_games", { tags: [13] });

    expect(res.structuredContent.items).toHaveLength(37);
    expect(res.structuredContent.nextCursor).toBeNull();
    expect(res.text).toContain("End of the list.");
  });
});

describe("end of the list", () => {
  it("handles an empty page past the end (the list shrank since page 1): no items, no cursor", async () => {
    const h = await createTestServer();
    // The site's real answer past the end: 200, no items, currScreen = the requested offset.
    const pastEnd = h.site.fixture(CHAIN_NEXT(150));
    h.site.always(CHAIN_NEXT(50), {
      status: pastEnd.meta.status,
      headers: { ...pastEnd.meta.headers },
      body: pastEnd.body.toString("utf8"),
    });

    const p1 = await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] });
    const p2 = await h.callTool("browse_screens", { cursor: p1.structuredContent.nextCursor });

    expect(p2.isError, p2.text).toBe(false);
    expect(p2.structuredContent.items).toEqual([]);
    expect(p2.structuredContent.nextCursor).toBeNull();
    expect(p2.text).toContain("End of the list.");
  });

  it("reports a later page without its offset as changed markup", async () => {
    const h = await createTestServer();
    h.site.alter(CHAIN_NEXT(50), (body) => body.replace(/var currScreen/g, "var renamed"));

    const p1 = await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] });
    const p2 = await h.callTool("browse_screens", { cursor: p1.structuredContent.nextCursor });

    expect(p2.isError).toBe(true);
    expect(p2.text).toMatch(/changed its markup/);
  });
});

describe("cursor", () => {
  it("rejects a malformed or modified cursor with a tool error, without asking the site", async () => {
    const h = await createTestServer();
    const cursor: string = (await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] })).structuredContent.nextCursor;
    const mid = Math.floor(cursor.length / 3);
    const flipped = cursor.slice(0, mid) + (cursor[mid] === "A" ? "B" : "A") + cursor.slice(mid + 1);
    const requestsBefore = h.site.requests.length;

    for (const bad of ["garbage", "e30", flipped, `x${cursor}`, cursor.slice(0, -1), `${cursor}.x`]) {
      const res = await h.callTool("browse_screens", { cursor: bad });

      expect(res.isError, bad).toBe(true);
      expect(res.text).toMatch(/Invalid cursor/);
    }
    expect(h.site.requests).toHaveLength(requestsBefore);
  });

  it("still works after a server restart (it carries the whole query)", async () => {
    const h = await createTestServer();
    const cursor = (await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] })).structuredContent.nextCursor;

    const h2 = await h.restart();
    const res = await h2.callTool("browse_screens", { cursor });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.items).toHaveLength(50);
    expect(h.site.requests.at(-1)!.url).toBe(CHAIN_NEXT(50));
  });

  it("serves a later page from the cache, unless refresh is asked for", async () => {
    const h = await createTestServer();
    const cursor = (await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] })).structuredContent.nextCursor;

    const a = await h.callTool("browse_screens", { cursor });
    const b = await h.callTool("browse_screens", { cursor });
    const c = await h.callTool("browse_screens", { cursor, refresh: true });

    expect(b.structuredContent.items).toEqual(a.structuredContent.items);
    expect(c.structuredContent.items).toEqual(a.structuredContent.items);
    expect(h.site.requests.map((r) => r.url)).toEqual([CHAIN, CHAIN_NEXT(50), CHAIN_NEXT(50)]);
  });

  it("rejects a browse_screens cursor in browse_games and the reverse", async () => {
    const h = await createTestServer();
    const screens = (await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] })).structuredContent.nextCursor;
    const games = (await h.callTool("browse_games", {})).structuredContent.nextCursor;
    const requestsBefore = h.site.requests.length;

    const a = await h.callTool("browse_games", { cursor: screens });
    const b = await h.callTool("browse_screens", { cursor: games });

    expect(a.isError).toBe(true);
    expect(a.text).toMatch(/belongs to browse_screens/);
    expect(b.isError).toBe(true);
    expect(b.text).toMatch(/belongs to browse_games/);
    expect(h.site.requests).toHaveLength(requestsBefore);
  });
});

describe("limit", () => {
  it("returns 10 items and a cursor that continues right after them, across the site's page boundary", async () => {
    const h = await createTestServer();
    const full1 = imageIds(await h.callTool("browse_screens", { screenType: 71, tags: [9, 15] }));

    const seen: number[] = [];
    const texts: string[] = [];
    let res = await h.callTool("browse_screens", { screenType: 71, tags: [9, 15], limit: 10 });
    for (;;) {
      expect(res.isError, res.text).toBe(false);
      seen.push(...imageIds(res));
      texts.push(res.text);
      if (!res.structuredContent.nextCursor) break;
      res = await h.callTool("browse_screens", { cursor: res.structuredContent.nextCursor, limit: 10 });
    }

    // 5 calls of 10 on page 1, 5 on page 2, then the last 7.
    expect(texts).toHaveLength(11);
    expect(seen.slice(0, 10)).toEqual(full1.slice(0, 10));
    expect(seen.slice(0, 50)).toEqual(full1);
    expect(seen).toHaveLength(107);
    expect(new Set(seen).size).toBe(107);
    expect(texts[0]).toContain("showing 1-10.");
    expect(texts[1]).toContain("showing 11-20.");
    expect(texts[5]).toContain("showing 51-60.");
    expect(texts[10]).toContain("showing 101-107.");
    // Only the URLs the site's own "load more" uses, each fetched once (the rest are cache hits).
    expect(h.site.requests.map((r) => r.url)).toEqual([CHAIN, CHAIN_NEXT(50), CHAIN_NEXT(100)]);
  });

  it("trims a games page too", async () => {
    const h = await createTestServer();

    const p1 = await h.callTool("browse_games", { tags: [13], limit: 30 });
    const p2 = await h.callTool("browse_games", { cursor: p1.structuredContent.nextCursor, limit: 30 });

    expect(p1.structuredContent.items).toHaveLength(30);
    expect(p2.structuredContent.items).toHaveLength(7);
    expect(p2.structuredContent.nextCursor).toBeNull();
    expect(p2.structuredContent.total).toBe(37);
  });

  it("rejects a limit outside 1-50", async () => {
    const h = await createTestServer();

    for (const limit of [0, 51, 2.5]) {
      const res = await h.callTool("browse_screens", { screenType: 71, limit });
      expect(res.isError).toBe(true);
    }
    expect(h.site.requests).toEqual([]);
  });
});
