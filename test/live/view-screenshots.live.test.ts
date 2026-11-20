import { describe, expect, it } from "vitest";
import { createLiveTestServer } from "../support/live.js";

// Structure-only assertions: the live site's content changes over time.
describe("view_screenshots (live)", () => {
  it("shows a thumbnail of a screen seen in get_game", async () => {
    const h = await createLiveTestServer();
    const game = await h.callTool("get_game", { gameId: 534 });
    expect(game.isError, game.text).toBe(false);
    const imageId = game.structuredContent.sections[0].screens[0].imageId;

    const res = await h.callTool("view_screenshots", { images: [imageId] });

    expect(res.isError, res.text).toBe(false);
    expect(res.images).toHaveLength(1);
    expect(res.images[0]!.mimeType).toBe("image/jpeg");
    expect(Buffer.from(res.images[0]!.data, "base64").subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(res.text).toContain(`autoload=${imageId}`);
  });
});
