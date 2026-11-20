import { describe, expect, it } from "vitest";
import { createTestServer } from "./support/harness.js";
import { responses } from "./support/fake-site.js";

const SITE = "https://www.gameuidatabase.com";

describe("get_game", () => {
  it("returns Hades' context: year, platform, series, contributor, tags by dimension, related titles, footage", async () => {
    const h = await createTestServer();

    const res = await h.callTool("get_game", { gameId: 534 });

    expect(res.isError, res.text).toBe(false);
    const game = res.structuredContent;
    expect(game).toMatchObject({
      id: 534,
      name: "Hades",
      year: 2018,
      platform: { id: 1, name: "Console & PC" },
      series: { id: 167, name: "Hades" },
      contributor: { name: "Travis Luckenbaugh", url: "https://www.x.com/TL_84" },
      youtubeUrl: "https://www.youtube.com/watch?v=CuxhFFCJzIU",
      headerImageUrl: `${SITE}/uploads/Hades01242021-120222-29319.jpg`,
      url: `${SITE}/gameData.php?id=534`,
    });
    expect(game.tags).toEqual({
      controls_display: [
        { id: 80, name: "Gamepad" },
        { id: 86, name: "Switch / WiiU" },
        { id: 92, name: "Widescreen" },
      ],
      genre: [
        { id: 15, name: "Action" },
        { id: 13, name: "Roguelike" },
      ],
      game_aesthetic: [{ id: 20, name: "2D Art" }],
      camera: [{ id: 43, name: "Top-Down" }],
      theme: [
        { id: 54, name: "Ancient Greece" },
        { id: 72, name: "Underworld" },
      ],
      ui_style: [
        { id: 106, name: "Hand Drawn/Painted" },
        { id: 102, name: "Skeuomorphic" },
      ],
    });
    expect(game.related).toHaveLength(15);
    expect(game.related[0]).toEqual({
      id: 1549,
      name: "Cult of the Lamb",
      logoUrl: `${SITE}/uploads/logo/CultoftheLamb_Logo_10182022-105553.jpg`,
      url: `${SITE}/gameData.php?id=1549`,
    });
    expect(game.related).toContainEqual(expect.objectContaining({ id: 2192, name: "Hades II" }));
    // The page's JSON-LD block is a hard-coded template for another game.
    expect(JSON.stringify(game)).not.toContain("Piece by Piece");
    expect(res.text).not.toContain("Piece by Piece");
    expect(res.text).toContain("Hades (2018)");
    expect(res.text).toContain(`${SITE}/gameData.php?id=534`);
    // By default the HUD and video tabs follow the main page, one after another.
    expect(h.site.requests.map((r) => r.url)).toEqual([
      `${SITE}/gameData.php?id=534`,
      `${SITE}/gameData_HUD.php?id=534&t=`,
      `${SITE}/gameData_video.php?id=534&t=`,
    ]);
    expect(h.clock.sleeps).toEqual([3000, 3000]);
  });

  it("groups Hades' Overview screens under the site's sections, with screen types from the buttons", async () => {
    const h = await createTestServer();

    const res = await h.callTool("get_game", { gameId: 534 });

    expect(res.isError, res.text).toBe(false);
    const { sections, screenCount } = res.structuredContent;
    expect(sections.map((s: any) => [s.title, s.screens.length])).toEqual([
      ["Title and Settings", 5],
      ["Modals and Text", 5],
      ["Game States", 5],
      ["Stats and Resources", 9],
      ["Information & Extras", 12],
      ["HUD and Overlays", 14],
    ]);
    expect(screenCount).toBe(50);
    expect(sections[0].screens[0]).toEqual({
      imageId: 19649,
      sections: ["Title and Settings"],
      screenTypes: [
        { id: 1, name: "Title Screen" },
        { id: 2, name: "Mode & Screen Select" },
      ],
      thumbUrl: `${SITE}/uploads/Hades01242021-120214-69013_thumb.jpg`,
      imageUrl: `${SITE}/uploads/Hades01242021-120214-69013.jpg`,
      width: 1920,
      height: 1080,
      isVideo: false,
      permalink: `${SITE}/gameData.php?id=534&autoload=19649`,
    });
    expect(sections[0].screens[1]).toMatchObject({ imageId: 19650, screenTypes: [{ id: 22, name: "Load/Save" }] });
    expect(res.text).toContain("## Title and Settings (5)");
    expect(res.text).toContain("- 19649: Title Screen, Mode & Screen Select");
  });

  it("returns a screen shown in several sections once, listing all its sections and merged screen types", async () => {
    const h = await createTestServer();

    // A Hat in Time: 43 Overview cards for 37 unique image IDs.
    const res = await h.callTool("get_game", { gameId: 75 });

    expect(res.isError, res.text).toBe(false);
    const { sections, screenCount } = res.structuredContent;
    const screens = sections.flatMap((s: any) => s.screens);
    const repeats = sections.flatMap((s: any) => s.repeats);
    expect(screenCount).toBe(37);
    expect(screens).toHaveLength(37);
    expect(new Set(screens.map((s: any) => s.imageId)).size).toBe(37);
    expect(repeats).toHaveLength(6);

    const dialogue = screens.find((s: any) => s.imageId === 680);
    expect(dialogue).toMatchObject({
      sections: ["Modals and Text", "HUD and Overlays"],
      screenTypes: [
        { id: 162, name: "Dialogue & Speech" },
        { id: 133, name: "Player Vitals" },
        { id: 139, name: "Collection Counters" },
      ],
      isVideo: false,
    });
    const modals = sections.find((s: any) => s.title === "Modals and Text");
    const hud = sections.find((s: any) => s.title === "HUD and Overlays");
    expect(modals.screens.map((s: any) => s.imageId)).toContain(680);
    expect(hud.screens.map((s: any) => s.imageId)).not.toContain(680);
    expect(hud.repeats).toContainEqual({
      imageId: 680,
      screenTypes: [
        { id: 133, name: "Player Vitals" },
        { id: 139, name: "Collection Counters" },
      ],
    });

    // A video appearing in three sections, at different points of the video.
    const loading = screens.find((s: any) => s.imageId === 79368);
    expect(loading.sections).toEqual(["Title and Settings", "Game States", "HUD and Overlays"]);
    expect(loading.screenTypes.map((t: any) => t.id)).toEqual([3, 52, 54, 159]);
    expect(loading.timestamp).toBe(24.764902);
    expect(hud.repeats).toContainEqual({
      imageId: 79368,
      screenTypes: [{ id: 159, name: "Notification: Tutorials & Hints" }],
      timestamp: 1.348769,
    });
  });

  it("resolves every Overview image ID through the image registry, with URLs, size and game", async () => {
    const h = await createTestServer();

    // get_game builds its screens by reading each image ID back from the registry.
    const res = await h.callTool("get_game", { gameId: 534 });

    expect(res.isError, res.text).toBe(false);
    const screens = res.structuredContent.sections.flatMap((s: any) => s.screens);
    expect(screens).toHaveLength(50);
    for (const s of screens) {
      expect(s.thumbUrl).toMatch(/^https:\/\/www\.gameuidatabase\.com\/uploads\/Hades[\w-]+_thumb\.jpg$/);
      expect(s.imageUrl).toBe(s.thumbUrl.replace("_thumb.jpg", ".jpg"));
      expect(s).toMatchObject({ width: 1920, height: 1080, isVideo: false });
      expect(s.permalink).toBe(`${SITE}/gameData.php?id=534&autoload=${s.imageId}`);
      expect(s.screenTypes.length).toBeGreaterThan(0);
    }
  });

  it("marks Overview videos with their MP4 and uses the poster frame as the image, never the MP4", async () => {
    const h = await createTestServer();

    const res = await h.callTool("get_game", { gameId: 75 });

    expect(res.isError, res.text).toBe(false);
    const screens = res.structuredContent.sections.flatMap((s: any) => s.screens);
    const poster = `${SITE}/uploads/video/A-Hat-in-Time07202024-111452-17964_thumb.jpg`;
    expect(screens.find((s: any) => s.imageId === 79362)).toMatchObject({
      isVideo: true,
      videoUrl: `${SITE}/uploads/video/A-Hat-in-Time07202024-111452-17964.mp4`,
      thumbUrl: poster,
      imageUrl: poster,
      permalink: `${SITE}/gameData.php?id=75&autoload=79362`,
    });
    for (const s of screens) expect(s.imageUrl).not.toMatch(/\.mp4$/);
    expect(res.text).toMatch(/- 79362 \[video\]: Title Screen/);
  });

  it("names image-only age-rating badges from the page's own filter menu", async () => {
    const h = await createTestServer();

    const res = await h.callTool("get_game", { gameId: 75 });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.tags.age_rating).toEqual([
      { id: 32, name: "ESRB Teen" },
      { id: 37, name: "PEGI 7" },
    ]);
    expect(res.structuredContent.series).toBeUndefined();
    expect(res.structuredContent.contributor).toBeUndefined();
  });

  it("decodes HTML entities in the game name", async () => {
    const h = await createTestServer();

    const res = await h.callTool("get_game", { gameId: 2600 });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent).toMatchObject({ name: "Queen's Domain", year: 2026, screenCount: 32 });
  });

  describe("HUD tab", () => {
    it("groups Hades' HUD-element crops by HUD category, each linking to its full screenshot", async () => {
      const h = await createTestServer();

      const res = await h.callTool("get_game", { gameId: 534 });

      expect(res.isError, res.text).toBe(false);
      const { hud } = res.structuredContent;
      expect(hud.map((c: any) => [c.screenTypeId, c.category, c.items.length])).toEqual([
        [139, "Collection Counters", 1],
        [131, "Equipped Items & Abilities", 2],
        [143, "Enemy Health & Damage", 3],
        [133, "Player Vitals", 1],
        [161, "Area/Level Name", 2],
        [158, "Notification: Unlocks & Achievements", 3],
        [155, "Objectives: Pinned Mission", 2],
        [146, "Controls Reference", 2],
        [151, "Button Prompts (Contextual)", 1],
      ]);
      // The site writes crop URLs as `.com//uploads/uxthumbs/…`; the single-slash form serves the same JPEG.
      expect(hud[0].items[0]).toEqual({
        imageId: 19690,
        cropUrl: `${SITE}/uploads/uxthumbs/Hades_26888.jpg`,
        cropped: true,
        thumbUrl: `${SITE}/uploads/Hades01242021-120219-64989_thumb.jpg`,
        imageUrl: `${SITE}/uploads/Hades01242021-120219-64989.jpg`,
        width: 1920,
        height: 1080,
        permalink: `${SITE}/gameData.php?id=534&autoload=19690`,
      });
      // One screenshot can hold several HUD elements: every crop is kept.
      const controls = hud.find((c: any) => c.category === "Controls Reference");
      const prompts = hud.find((c: any) => c.category === "Button Prompts (Contextual)");
      expect(controls.items[0]).toMatchObject({ imageId: 19714, cropUrl: `${SITE}/uploads/uxthumbs/Hades_26899.jpg` });
      expect(prompts.items[0]).toMatchObject({ imageId: 19714, cropUrl: `${SITE}/uploads/uxthumbs/Hades_26908.jpg` });
      // A card without a crop shows the whole screenshot's thumbnail.
      const area = hud.find((c: any) => c.category === "Area/Level Name");
      expect(area.items[0]).toMatchObject({
        imageId: 19673,
        cropUrl: `${SITE}/uploads/Hades01242021-120217-82303_thumb.jpg`,
        cropped: false,
      });
      expect(res.text).toContain("## HUD: Collection Counters (1)");
      expect(res.text).toContain(`- 19690: crop ${SITE}/uploads/uxthumbs/Hades_26888.jpg`);
    });

    it("marks a HUD element shown in a video with the MP4 and the moment it appears", async () => {
      const h = await createTestServer();

      const res = await h.callTool("get_game", { gameId: 75, include: ["hud"] });

      expect(res.isError, res.text).toBe(false);
      const counters = res.structuredContent.hud.find((c: any) => c.category === "Collection Counters");
      const video = `${SITE}/uploads/video/A-Hat-in-Time07202024-111452-12145`;
      expect(counters.items[1]).toEqual({
        imageId: 79367,
        cropUrl: `${video}_2.333506_thumb.jpg`,
        cropped: false,
        thumbUrl: `${video}_thumb.jpg`,
        imageUrl: `${video}_thumb.jpg`,
        width: 1920,
        height: 1080,
        isVideo: true,
        videoUrl: `${video}.mp4`,
        timestamp: 2.333506,
        permalink: `${SITE}/gameData.php?id=75&autoload=79367`,
      });
      expect(counters.items[0]).toMatchObject({ imageId: 680, cropped: true });
      expect(counters.items[0]).not.toHaveProperty("isVideo");
      expect(res.text).toContain(`- 79367 [video @ 2.3s]: frame ${video}_2.333506_thumb.jpg`);
    });

    it("returns an empty HUD list for a game without HUD content, with the rest of the game", async () => {
      const h = await createTestServer();

      // A Case of Distrust: its HUD tab is a bare, empty `.gallery` (recorded).
      const res = await h.callTool("get_game", { gameId: 843, include: ["overview", "hud"] });

      expect(res.isError, res.text).toBe(false);
      expect(res.structuredContent).toMatchObject({ id: 843, name: "A Case of Distrust", hud: [] });
      expect(res.structuredContent.screenCount).toBeGreaterThan(0);
      expect(res.text).toContain("No HUD & Gameplay elements for this game.");
    });
  });

  describe("video tab", () => {
    const VIDEO = `${SITE}/uploads/video/A-Hat-in-Time07202024-111452`;

    it("lists each video once with its MP4, poster and the documented transition/animation moments", async () => {
      const h = await createTestServer();

      // A Hat in Time: 31 cards (6 Menu Navigation, 13 Screen Transitions, 12 Looping Effects) for 12 videos.
      const res = await h.callTool("get_game", { gameId: 75 });

      expect(res.isError, res.text).toBe(false);
      const { videos } = res.structuredContent;
      expect(videos.map((v: any) => v.imageId)).toEqual([
        79362, 79364, 79365, 79369, 79370, 79371, 79368, 79372, 79373, 79374, 79363, 79367,
      ]);
      expect(videos[0]).toMatchObject({
        imageId: 79362,
        videoUrl: `${VIDEO}-17964.mp4`,
        posterUrl: `${VIDEO}-17964_thumb.jpg`,
        width: 1920,
        height: 1080,
        sections: ["Menu Navigation", "Looping Effects"],
        moments: [
          {
            section: "Looping Effects",
            timestamp: 14.184197,
            posterUrl: `${VIDEO}-17964_14.184197_thumb.jpg`,
            tags: [{ id: 238, name: "Animated Nav Cursor" }],
          },
        ],
        permalink: `${SITE}/gameData.php?id=75&autoload=79362`,
      });
      const cameraWork = videos.find((v: any) => v.imageId === 79364);
      expect(cameraWork.moments.map((m: any) => [m.section, m.timestamp, m.tags[0].id])).toEqual([
        ["Screen Transitions", 2.892381, 221],
        ["Screen Transitions", 2.091414, 224],
        ["Looping Effects", 5.273033, 231],
        ["Looping Effects", 6.563481, 236],
        ["Looping Effects", 6.407947, 238],
      ]);
      // A video documented only by its moments still gets a poster.
      const particles = videos.find((v: any) => v.imageId === 79367);
      expect(particles).toMatchObject({
        videoUrl: `${VIDEO}-12145.mp4`,
        sections: ["Looping Effects"],
        posterUrl: expect.stringMatching(/^https:\/\/www\.gameuidatabase\.com\/uploads\/video\/.+_thumb\.jpg$/),
      });
      for (const v of videos) expect(v.posterUrl).not.toMatch(/\.mp4$/);
      expect(res.text).toContain("12 videos");
      expect(res.text).toContain(`- 79362: ${VIDEO}-17964.mp4 (poster ${VIDEO}-17964_thumb.jpg)`);
      expect(res.text).toContain("Animated Nav Cursor @ 14.2s");
    });

    it("returns an empty video list for a game without videos", async () => {
      const h = await createTestServer();

      const res = await h.callTool("get_game", { gameId: 534 });

      expect(res.isError, res.text).toBe(false);
      expect(res.structuredContent.videos).toEqual([]);
      expect(res.text).toContain("No Menu Flow & Animation videos");
    });

    it("takes a video's screen types from the Overview, not from the video tab's mispaired buttons", async () => {
      const h = await createTestServer();

      // The video tab lists button labels alphabetically but scrn IDs numerically: its card
      // for 79364 labels scrn=6 "Button Prompts (Contextual)". The main page (always fetched)
      // pairs them correctly, even when its Overview is not returned.
      const res = await h.callTool("get_game", { gameId: 75, include: ["videos"] });

      expect(res.isError, res.text).toBe(false);
      const worldMap = res.structuredContent.videos.find((v: any) => v.imageId === 79364);
      expect(worldMap.screenTypes).toEqual([
        { id: 6, name: "Level Select: World Map" },
        { id: 103, name: "Stage Intro" },
        { id: 151, name: "Button Prompts (Contextual)" },
      ]);
      const titleVideo = res.structuredContent.videos.find((v: any) => v.imageId === 79362);
      expect(titleVideo.screenTypes).toContainEqual({ id: 1, name: "Title Screen" });
      expect(titleVideo.screenTypes).not.toContainEqual({ id: 1, name: "Mode & Screen Select" });
    });
  });

  describe("viewing tab images", () => {
    it("shows a video's poster from the video tab through view_screenshots by image ID", async () => {
      const h = await createTestServer();
      const game = await h.callTool("get_game", { gameId: 75, include: ["videos"] });
      const video = game.structuredContent.videos.find((v: any) => v.imageId === 79362);

      const res = await h.callTool("view_screenshots", { images: [video.imageId] });

      expect(res.isError, res.text).toBe(false);
      expect(res.images).toEqual([
        { data: h.site.fixture(video.posterUrl).body.toString("base64"), mimeType: "image/jpeg" },
      ]);
      expect(res.text).toContain(video.videoUrl);
      expect(h.site.requestsTo(/\.mp4/)).toEqual([]);
    });

    it("registers tab images the Overview does not show, so view_screenshots resolves them by ID", async () => {
      const h = await createTestServer();
      // Every tab image of the recorded games is also an Overview screen: hide two from the main page.
      h.site.alter(`${SITE}/gameData.php?id=75`, (html) =>
        html.replaceAll('data-imageid="79362"', 'data-imageid="9079362"').replaceAll('data-imageid="680"', 'data-imageid="9000680"'),
      );
      const game = await h.callTool("get_game", { gameId: 75, include: ["hud", "videos"] });
      expect(game.isError, game.text).toBe(false);

      const video = await h.callTool("view_screenshots", { images: [79362] });
      expect(video.isError, video.text).toBe(false);
      expect(video.structuredContent.images).toEqual([
        expect.objectContaining({
          imageId: 79362,
          gameId: 75,
          url: `${SITE}/uploads/video/A-Hat-in-Time07202024-111452-17964_thumb.jpg`,
          isVideo: true,
          videoUrl: `${SITE}/uploads/video/A-Hat-in-Time07202024-111452-17964.mp4`,
        }),
      ]);
      // The video's screen types were only on the main page, and the tab's are mispaired: none claimed.
      const listed = game.structuredContent.videos.find((v: any) => v.imageId === 79362);
      expect(listed).not.toHaveProperty("screenTypes");

      const hudShot = game.structuredContent.hud.flatMap((c: any) => c.items).find((i: any) => i.imageId === 680);
      expect(hudShot).toMatchObject({ imageUrl: expect.stringMatching(/^https:\/\/www\.gameuidatabase\.com\/uploads\/.+\.jpg$/) });
    });

    it("shows a HUD crop through view_screenshots by its URL", async () => {
      const h = await createTestServer();
      const game = await h.callTool("get_game", { gameId: 534, include: ["hud"] });
      const crop = game.structuredContent.hud[0].items[0].cropUrl;

      const res = await h.callTool("view_screenshots", { images: [crop] });

      expect(res.isError, res.text).toBe(false);
      expect(res.images).toEqual([{ data: h.site.fixture(crop).body.toString("base64"), mimeType: "image/jpeg" }]);
    });
  });

  describe("include", () => {
    it('fetches only the main page for include: ["overview"]', async () => {
      const h = await createTestServer();

      const res = await h.callTool("get_game", { gameId: 75, include: ["overview"] });

      expect(res.isError, res.text).toBe(false);
      expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/gameData.php?id=75`]);
      expect(res.structuredContent.sections.length).toBeGreaterThan(0);
      expect(res.structuredContent).not.toHaveProperty("hud");
      expect(res.structuredContent).not.toHaveProperty("videos");
    });

    it("fetches the main page for the metadata and only the requested tabs, spaced like any page", async () => {
      const h = await createTestServer();

      const res = await h.callTool("get_game", { gameId: 75, include: ["videos"] });

      expect(res.isError, res.text).toBe(false);
      expect(h.site.requests.map((r) => r.url)).toEqual([
        `${SITE}/gameData.php?id=75`,
        `${SITE}/gameData_video.php?id=75&t=`,
      ]);
      expect(h.clock.sleeps).toEqual([3000]);
      expect(res.structuredContent).toMatchObject({ id: 75, name: "A Hat in Time" });
      expect(res.structuredContent.videos).toHaveLength(12);
      expect(res.structuredContent).not.toHaveProperty("sections");
      expect(res.structuredContent).not.toHaveProperty("hud");
      expect(res.text).not.toContain("Overview screens");
    });

    it("rejects an unknown part name as invalid input", async () => {
      const h = await createTestServer();

      const res = await h.callTool("get_game", { gameId: 534, include: ["screens"] });

      expect(res.isError).toBe(true);
      expect(h.site.requests).toEqual([]);
    });
  });

  describe("failures", () => {
    const HADES = `${SITE}/gameData.php?id=534`;

    it("reports a nonexistent game ID as a clear error without following the redirect", async () => {
      const h = await createTestServer();

      const res = await h.callTool("get_game", { gameId: 999999 });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("no game with ID 999999");
      expect(res.text).toMatch(/search/);
      expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/gameData.php?id=999999`]);
    });

    it("reports an unexpected redirect as an HTTP error, not as a missing game", async () => {
      const h = await createTestServer();
      h.site.enqueue(HADES, { status: 301, headers: { location: "https://example.com/elsewhere" }, body: "" });

      const res = await h.callTool("get_game", { gameId: 534 });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("HTTP 301");
      expect(res.text).not.toContain("no game with ID");
    });

    const HUD = `${SITE}/gameData_HUD.php?id=534&t=`;
    const VIDEOS = `${SITE}/gameData_video.php?id=534&t=`;

    it("reports a blocked HUD tab as a blocked-site error and skips the video tab", async () => {
      const h = await createTestServer();
      h.site.always(HUD, responses.challenge());

      const res = await h.callTool("get_game", { gameId: 534 });

      expect(res.isError).toBe(true);
      expect(res.text).toMatch(/blocked this client \(Cloudflare challenge\)/);
      expect(h.site.requests.map((r) => r.url)).toEqual([HADES, HUD]);
    });

    it("reports a failing video tab as an HTTP error naming the tab URL", async () => {
      const h = await createTestServer();
      h.site.always(VIDEOS, responses.serverError(500));

      const res = await h.callTool("get_game", { gameId: 534, include: ["videos"] });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("HTTP 500");
      expect(res.text).toContain(VIDEOS);
    });

    it("turns a HUD tab without a gallery into a markup error naming the tab URL", async () => {
      const h = await createTestServer();
      h.site.alter(HUD, (html) => html.replace('class="gallery"', 'class="galleryX"'));

      const res = await h.callTool("get_game", { gameId: 534, include: ["hud"] });

      expect(res.isError).toBe(true);
      expect(res.text).toContain(HUD);
      expect(res.text).toMatch(/markup/i);
    });

    it("turns a video card without an image ID into a markup error, not a silently shorter list", async () => {
      const h = await createTestServer();
      const videos75 = `${SITE}/gameData_video.php?id=75&t=`;
      h.site.alter(videos75, (html) => html.replace('data-imageid="79367"', ""));

      const res = await h.callTool("get_game", { gameId: 75, include: ["videos"] });

      expect(res.isError).toBe(true);
      expect(res.text).toContain(videos75);
      expect(res.text).toMatch(/markup/i);
    });

    it("rejects a non-integer game ID as invalid input", async () => {
      const h = await createTestServer();

      const res = await h.callTool("get_game", { gameId: "hades" });

      expect(res.isError).toBe(true);
      expect(h.site.requests).toEqual([]);
    });

    it("turns a page without a game title into a markup error naming the URL", async () => {
      const h = await createTestServer();
      h.site.alter(HADES, (html) => html.replaceAll("heading3", "headingX"));

      const res = await h.callTool("get_game", { gameId: 534 });

      expect(res.isError).toBe(true);
      expect(res.text).toContain(HADES);
      expect(res.text).toMatch(/markup/i);
    });

    it("turns an Overview card without an image ID into a markup error, not a silently shorter list", async () => {
      const h = await createTestServer();
      h.site.alter(HADES, (html) => html.replace('data-imageid="19649"', ""));

      const res = await h.callTool("get_game", { gameId: 534 });

      expect(res.isError).toBe(true);
      expect(res.text).toContain(HADES);
      expect(res.text).toMatch(/markup/i);
    });
  });
});
