import { describe, expect, it } from "vitest";
import { createLiveTestServer } from "../support/live.js";

// Structure-only assertions: the live site's content changes over time.
describe("get_game (live)", () => {
  it("returns Hades with its year, tags and Overview screens grouped by section", async () => {
    const h = await createLiveTestServer();

    const res = await h.callTool("get_game", { gameId: 534 });

    expect(res.isError, res.text).toBe(false);
    const game = res.structuredContent;
    expect(game).toMatchObject({ id: 534, name: "Hades", year: 2018, series: { id: 167 } });
    expect(game.platform).toMatchObject({ id: expect.any(Number), name: expect.any(String) });
    expect(Object.keys(game.tags).length).toBeGreaterThan(0);
    expect(game.related.length).toBeGreaterThan(0);
    expect(game.sections.length).toBeGreaterThan(0);
    expect(game.screenCount).toBeGreaterThan(0);
    const first = game.sections[0].screens[0];
    expect(first.thumbUrl).toMatch(/^https:\/\/www\.gameuidatabase\.com\/uploads\/.+_thumb\.jpg$/);
    expect(first.screenTypes.length).toBeGreaterThan(0);
    // HUD and video tabs (fetched by default).
    expect(game.hud.length).toBeGreaterThan(0);
    expect(game.hud[0]).toMatchObject({ category: expect.any(String), screenTypeId: expect.any(Number) });
    expect(game.hud.flatMap((c: any) => c.items).some((i: any) => i.cropped)).toBe(true);
    expect(Array.isArray(game.videos)).toBe(true);
  });

  it("returns A Hat in Time's videos with MP4 and poster URLs", async () => {
    const h = await createLiveTestServer();

    const res = await h.callTool("get_game", { gameId: 75, include: ["videos"] });

    expect(res.isError, res.text).toBe(false);
    const { videos } = res.structuredContent;
    expect(videos.length).toBeGreaterThan(0);
    for (const v of videos) {
      expect(v.videoUrl).toMatch(/^https:\/\/www\.gameuidatabase\.com\/uploads\/.+\.mp4$/);
      expect(v.posterUrl).toMatch(/^https:\/\/www\.gameuidatabase\.com\/uploads\/.+_thumb\.jpg$/);
    }
    expect(videos.some((v: any) => v.moments.length > 0)).toBe(true);
  });

  it("reports a nonexistent game ID as a tool error", async () => {
    const h = await createLiveTestServer();

    const res = await h.callTool("get_game", { gameId: 999999 });

    expect(res.isError).toBe(true);
    expect(res.text).toContain("no game with ID 999999");
  });
});
