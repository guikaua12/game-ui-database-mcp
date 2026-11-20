import { describe, expect, it } from "vitest";
import { createLiveTestServer } from "../support/live.js";

// Structure-only assertions: the live site's content changes over time.
describe("browse (live)", () => {
  it("lists Inventory: Browse screens with a total and 50 items with image URLs and a game", async () => {
    const h = await createLiveTestServer();

    const res = await h.callTool("browse_screens", { screenType: "Inventory: Browse" });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.total).toBeGreaterThan(0);
    expect(res.structuredContent.items).toHaveLength(50);
    for (const item of res.structuredContent.items) {
      expect(item).toMatchObject({
        imageId: expect.any(Number),
        gameId: expect.any(Number),
        gameName: expect.any(String),
        thumbUrl: expect.stringMatching(/^https:\/\/www\.gameuidatabase\.com\/uploads\/[^/]/),
        imageUrl: expect.stringMatching(/^https:\/\/www\.gameuidatabase\.com\/uploads\/[^/]/),
      });
    }
  });

  it("lists the games of a genre with logos", async () => {
    const h = await createLiveTestServer();

    const res = await h.callTool("browse_games", { tags: ["Roguelike"] });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.total).toBeGreaterThan(0);
    expect(res.structuredContent.items.length).toBeGreaterThan(0);
    expect(res.structuredContent.items[0]).toMatchObject({
      gameId: expect.any(Number),
      name: expect.any(String),
      logoUrl: expect.stringMatching(/^https:\/\/www\.gameuidatabase\.com\/uploads\/logo\//),
    });
  });
});
