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
    // Only URLs the site's own "load more" uses: page 1 on /?, then curr=50 and curr=100.
    expect(new Set(h.site.requests.map((r) => r.url))).toEqual(new Set([CHAIN, CHAIN_NEXT(50), CHAIN_NEXT(100)]));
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
