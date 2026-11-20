import { describe, expect, it } from "vitest";
import { createTestServer, type TestServer } from "./support/harness.js";

const SITE = "https://www.gameuidatabase.com";
const uploads = (file: string) => `${SITE}/uploads/${file}`;

// Hades (game 534) screens whose thumbnails are recorded.
const HADES_THUMBS = [
  uploads("Hades01242021-120214-69013_thumb.jpg"),
  uploads("Hades01242021-120214-96851_thumb.jpg"),
  uploads("Hades01242021-120220-13585_thumb.jpg"),
];

/** Image IDs of get_game's screens, looked up by thumbnail URL. */
async function hadesImageIds(h: TestServer, thumbUrls: string[]): Promise<number[]> {
  const game = await h.callTool("get_game", { gameId: 534 });
  expect(game.isError, game.text).toBe(false);
  const screens = game.structuredContent.sections.flatMap((s: any) => s.screens);
  return thumbUrls.map((url) => {
    const screen = screens.find((s: any) => s.thumbUrl === url);
    expect(screen, url).toBeDefined();
    return screen.imageId;
  });
}

const base64Of = (h: TestServer, url: string) => h.site.fixture(url).body.toString("base64");

describe("view_screenshots", () => {
  it("after get_game, returns one labelled JPEG thumbnail per image ID", async () => {
    const h = await createTestServer();
    const ids = await hadesImageIds(h, HADES_THUMBS);

    const res = await h.callTool("view_screenshots", { images: ids });

    expect(res.isError, res.text).toBe(false);
    expect(res.images).toEqual(HADES_THUMBS.map((url) => ({ data: base64Of(h, url), mimeType: "image/jpeg" })));
    // Each image is preceded by its label: game, screen types, permalink.
    expect(res.raw.content.map((c) => c.type)).toEqual(["text", "image", "text", "image", "text", "image"]);
    const firstLabel = (res.raw.content[0] as { text: string }).text;
    expect(firstLabel).toContain("Hades");
    expect(firstLabel).toContain("Title Screen, Mode & Screen Select");
    expect(firstLabel).toContain(`${SITE}/gameData.php?id=534&autoload=19649`);
    expect(res.structuredContent.images[0]).toMatchObject({
      imageId: 19649,
      gameId: 534,
      gameName: "Hades",
      url: HADES_THUMBS[0],
      permalink: `${SITE}/gameData.php?id=534&autoload=19649`,
    });
    expect(h.site.requestsTo(/\/uploads\//).map((r) => r.url)).toEqual(HADES_THUMBS);
  });
});
