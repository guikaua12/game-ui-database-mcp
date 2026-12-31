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
    // Each image is preceded by its label (game, screen types, permalink); the site credit closes the result.
    expect(res.raw.content.map((c) => c.type)).toEqual(["text", "image", "text", "image", "text", "image", "text"]);
    expect(res.text).toContain("gameuidatabase.com");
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

  it("rejects an empty list", async () => {
    const h = await createTestServer();

    const res = await h.callTool("view_screenshots", { images: [] });

    expect(res.isError).toBe(true);
    expect(res.text).not.toMatch(/Unexpected error/);
    expect(h.site.requests).toEqual([]);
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

describe("view_screenshots on videos", () => {
  const POSTER = uploads("video/A-Hat-in-Time07202024-111452-17964_thumb.jpg");
  const MP4 = uploads("video/A-Hat-in-Time07202024-111452-17964.mp4");

  for (const size of ["thumb", "full"] as const) {
    it(`returns the poster frame with the MP4 link in the label (size ${size})`, async () => {
      const h = await createTestServer();
      await h.callTool("get_game", { gameId: 75 });

      const res = await h.callTool("view_screenshots", { images: [79362], size });

      expect(res.isError, res.text).toBe(false);
      expect(res.images).toEqual([{ data: base64Of(h, POSTER), mimeType: "image/jpeg" }]);
      expect(res.text).toContain(MP4);
      expect(res.text).toMatch(/video/i);
      expect(res.structuredContent.images).toEqual([
        expect.objectContaining({ imageId: 79362, gameId: 75, url: POSTER, isVideo: true, videoUrl: MP4 }),
      ]);
      expect(h.site.requestsTo(/\.mp4/)).toEqual([]);
    });
  }

  it("shows the poster when given a known video's MP4 URL", async () => {
    const h = await createTestServer();
    await h.callTool("get_game", { gameId: 75 });

    const res = await h.callTool("view_screenshots", { images: [MP4] });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.images).toEqual([expect.objectContaining({ imageId: 79362, url: POSTER })]);
    expect(h.site.requestsTo(/\.mp4/)).toEqual([]);
  });
});

describe("view_screenshots with unknown image IDs", () => {
  it("tells the agent to browse or call get_game first, without fetching anything", async () => {
    const h = await createTestServer();

    const res = await h.callTool("view_screenshots", { images: [19649, 424242] });

    expect(res.isError).toBe(true);
    expect(res.text).toContain("19649, 424242");
    expect(res.text).toMatch(/browse/);
    expect(res.text).toContain("get_game first");
    expect(h.site.requests).toEqual([]);
  });
});

describe("view_screenshots with URLs", () => {
  it("shows a raw /uploads/ thumbnail URL without any prior lookup", async () => {
    const h = await createTestServer();
    const ashen = uploads("Ashen08302020-084024-44349_thumb.jpg");

    const res = await h.callTool("view_screenshots", { images: [ashen] });

    expect(res.isError, res.text).toBe(false);
    expect(res.images).toEqual([{ data: base64Of(h, ashen), mimeType: "image/jpeg" }]);
    expect(res.text).toContain(ashen);
    expect(res.structuredContent.images).toEqual([{ url: ashen }]);
    expect(h.site.requests.map((r) => r.url)).toEqual([ashen]);
  });

  it("labels a URL it has seen in get_game, and honours size for it", async () => {
    const h = await createTestServer();
    await hadesImageIds(h, []);

    const res = await h.callTool("view_screenshots", { images: [HADES_THUMBS[0]], size: "full" });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.images).toEqual([
      expect.objectContaining({ imageId: 19649, gameName: "Hades", url: uploads("Hades01242021-120214-69013.jpg") }),
    ]);
    expect(res.text).toContain(`${SITE}/gameData.php?id=534&autoload=19649`);
  });

  it("recognises a known image's URL written with the site's double slash or a query string", async () => {
    const h = await createTestServer();
    await hadesImageIds(h, []);
    const [thumb] = HADES_THUMBS as [string];

    const res = await h.callTool("view_screenshots", {
      images: [thumb.replace(`${SITE}/uploads/`, `${SITE}//uploads/`), `${thumb}?v=2#top`],
    });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.images).toEqual([
      expect.objectContaining({ imageId: 19649, gameName: "Hades", url: thumb }),
      expect.objectContaining({ imageId: 19649, gameName: "Hades", url: thumb }),
    ]);
    // One file, fetched once by its canonical URL.
    expect(h.site.requestsTo(/\/uploads\//).map((r) => r.url)).toEqual([thumb]);
  });

  it("counts unknown full-size URLs against the 3 full-size images, whatever the size asked for", async () => {
    const h = await createTestServer();
    const fullUrls = [1, 2, 3, 4].map((n) => uploads(`Game0${n}012020-000000-0000${n}.jpg`));

    const res = await h.callTool("view_screenshots", { images: [...fullUrls, uploads("Ashen08302020-084024-44349_thumb.jpg")] });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/at most 3 full-size images/);
    expect(res.text).toContain("4 of these");
    expect(h.site.requests).toEqual([]);
  });

  it("shows a known image's full-size URL as its thumbnail under size thumb, so it is not capped as full", async () => {
    const h = await createTestServer();
    await hadesImageIds(h, []);
    const full = uploads("Hades01242021-120214-69013.jpg");

    const res = await h.callTool("view_screenshots", { images: [full, full, full, full] });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.images.map((i: any) => i.url)).toEqual(Array(4).fill(HADES_THUMBS[0]));
    expect(h.site.requestsTo(full)).toEqual([]);
  });

  it("treats thumbnails and HUD crops as thumbnail-sized: 8 per call", async () => {
    const h = await createTestServer();
    const jpeg = h.site.fixture(HADES_THUMBS[0]!).body;
    h.site.always(/\/uploads\/uxthumbs\//, responses.ok(jpeg, "image/jpeg"));
    const crops = [1, 2, 3, 4, 5, 6].map((n) => `${SITE}//uploads/uxthumbs/Hades_${n}.jpg`);

    const res = await h.callTool("view_screenshots", { images: [...crops, ...HADES_THUMBS.slice(0, 2)] });

    expect(res.isError, res.text).toBe(false);
    expect(res.images).toHaveLength(8);
  });

  it("takes image IDs given as strings", async () => {
    const h = await createTestServer();
    await hadesImageIds(h, []);

    const res = await h.callTool("view_screenshots", { images: ["19649"] });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.images).toEqual([expect.objectContaining({ imageId: 19649, url: HADES_THUMBS[0] })]);
  });

  const notSiteImages = [
    "https://example.com/uploads/Hades01242021-120214-69013_thumb.jpg",
    "https://www.gameuidatabase.com.evil.example/uploads/x_thumb.jpg",
    "https://www.gameuidatabase.com@evil.example/uploads/x_thumb.jpg",
    "http://www.gameuidatabase.com/uploads/Hades01242021-120214-69013_thumb.jpg",
    "https://www.gameuidatabase.com/gameData.php?id=534",
    "https://www.gameuidatabase.com/uploads/../search.php?t=x",
    "file:///etc/passwd",
    "Hades title screen",
  ];
  for (const url of notSiteImages) {
    it(`rejects ${url} without fetching anything`, async () => {
      const h = await createTestServer();

      const res = await h.callTool("view_screenshots", { images: [uploads("Ashen08302020-084024-44349_thumb.jpg"), url] });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("https://www.gameuidatabase.com/uploads/");
      expect(h.site.requests).toEqual([]);
    });
  }

  it("rejects an MP4 URL (it would download a whole video), pointing at the poster instead", async () => {
    const h = await createTestServer();

    const res = await h.callTool("view_screenshots", {
      images: [uploads("video/A-Hat-in-Time07202024-111452-17964.mp4")],
    });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/poster/);
    expect(h.site.requests).toEqual([]);
  });

  it("fetches HUD-crop URLs written with the site's double slash in the image lane", async () => {
    const h = await createTestServer();
    const crop = `${SITE}//uploads/uxthumbs/Hades_1.jpg`;
    h.site.always(crop, responses.ok(h.site.fixture(HADES_THUMBS[0]!).body, "image/jpeg"));

    await h.callTool("search", { query: "Hades" });
    const res = await h.callTool("view_screenshots", { images: [crop] });

    expect(res.isError, res.text).toBe(false);
    expect(res.images).toHaveLength(1);
    // No page spacing: the image did not wait behind the search request.
    expect(h.clock.sleeps).toEqual([]);
  });
});

describe("view_screenshots when an image cannot be fetched", () => {
  const ASHEN = uploads("Ashen08302020-084024-44349_thumb.jpg");
  const GONE = uploads("Removed01012020-000000-00000_thumb.jpg");

  it("still returns the other images and says which one failed", async () => {
    const h = await createTestServer();
    h.site.always(GONE, { status: 404, headers: { "content-type": "text/html" }, body: "Not Found" });

    const res = await h.callTool("view_screenshots", { images: [GONE, ASHEN] });

    expect(res.isError, res.text).toBe(false);
    expect(res.images).toEqual([{ data: base64Of(h, ASHEN), mimeType: "image/jpeg" }]);
    expect(res.text).toContain(GONE);
    expect(res.text).toContain("HTTP 404");
  });

  it("is an error when no image could be fetched", async () => {
    const h = await createTestServer();
    h.site.always(GONE, { status: 404, headers: { "content-type": "text/html" }, body: "Not Found" });

    const res = await h.callTool("view_screenshots", { images: [GONE] });

    expect(res.isError).toBe(true);
    expect(res.text).toContain("HTTP 404");
  });

  it("never passes a non-image response off as an image", async () => {
    const h = await createTestServer();
    h.site.always(GONE, responses.html("<html><body>Oops</body></html>"));

    const res = await h.callTool("view_screenshots", { images: [GONE, ASHEN] });

    expect(res.images).toHaveLength(1);
    expect(res.text).toContain(GONE);
    expect(res.text).toMatch(/not an image/);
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
