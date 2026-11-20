import { describe, expect, it } from "vitest";
import { responses } from "./support/fake-site.js";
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

  it('size "full" returns the full-resolution file', async () => {
    const h = await createTestServer();
    const [titleScreen] = await hadesImageIds(h, HADES_THUMBS.slice(0, 1));
    const full = uploads("Hades01242021-120214-69013.jpg");

    const res = await h.callTool("view_screenshots", { images: [titleScreen], size: "full" });

    expect(res.isError, res.text).toBe(false);
    expect(res.images).toEqual([{ data: base64Of(h, full), mimeType: "image/jpeg" }]);
    expect(jpegSize(Buffer.from(res.images[0]!.data, "base64"))).toEqual({ width: 1920, height: 1080 });
    expect(res.structuredContent).toMatchObject({ size: "full", images: [{ imageId: 19649, url: full }] });
    expect(h.site.requestsTo(/\/uploads\//).map((r) => r.url)).toEqual([full]);
  });

  it("rejects more than 8 thumbnails or 3 full images, before fetching anything", async () => {
    const h = await createTestServer();
    const ids = await hadesImageIds(h, HADES_THUMBS);
    const requestsBefore = h.site.requests.length;

    const nine = await h.callTool("view_screenshots", { images: [...ids, ...ids, ...ids] });
    const four = await h.callTool("view_screenshots", { images: [...ids, ids[0]], size: "full" });

    expect(nine.isError).toBe(true);
    expect(nine.text).toMatch(/at most 8 thumbnails/);
    expect(four.isError).toBe(true);
    expect(four.text).toMatch(/at most 3 full-size images/);
    expect(h.site.requests).toHaveLength(requestsBefore);
  });

  it("accepts exactly 8 thumbnails and exactly 3 full images", async () => {
    const h = await createTestServer();
    const ids = await hadesImageIds(h, HADES_THUMBS);
    // Only one full-size file is recorded: serve its real bytes for the other two as well.
    const fullJpeg = h.site.fixture(uploads("Hades01242021-120214-69013.jpg")).body;
    h.site.always(/Hades01242021-120214-96851\.jpg$|Hades01242021-120220-13585\.jpg$/, responses.ok(fullJpeg, "image/jpeg"));

    const eight = await h.callTool("view_screenshots", { images: [...ids, ...ids, ids[0], ids[1]] });
    const three = await h.callTool("view_screenshots", { images: ids, size: "full" });

    expect(eight.isError, eight.text).toBe(false);
    expect(eight.images).toHaveLength(8);
    expect(three.isError, three.text).toBe(false);
    expect(three.images).toHaveLength(3);
  });
});

/** Width and height from a JPEG's SOF marker. */
function jpegSize(jpeg: Buffer): { width: number; height: number } {
  let at = 2;
  while (at < jpeg.length) {
    const marker = jpeg[at + 1]!;
    const length = jpeg.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: jpeg.readUInt16BE(at + 5), width: jpeg.readUInt16BE(at + 7) };
    }
    at += 2 + length;
  }
  throw new Error("no SOF marker");
}
