import { describe, expect, it } from "vitest";
import { createHttpsTransport } from "../src/site/transport.js";
import { responses } from "./support/fake-site.js";
import { createTestServer } from "./support/harness.js";

const SITE = "https://www.gameuidatabase.com";

describe("search", () => {
  it("finds Hades games with years, the Hades series and the screenshot text-match count", async () => {
    const h = await createTestServer();

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(false);
    expect(res.structuredContent.games).toEqual([
      {
        id: 534,
        name: "Hades",
        year: 2018,
        logoUrl: `${SITE}/uploads/logo/Hades_Logo_01242021-122446.jpg`,
        youtubeUrl: "https://www.youtube.com/watch?v=CuxhFFCJzIU",
        url: `${SITE}/gameData.php?id=534`,
      },
      {
        id: 2192,
        name: "Hades II",
        year: 2025,
        logoUrl: `${SITE}/uploads/logo/HadesII_Logo_10022025-043533.jpg`,
        url: `${SITE}/gameData.php?id=2192`,
      },
    ]);
    expect(res.structuredContent.series).toEqual([{ id: 167, name: "Hades", url: `${SITE}/?set=0&series=167` }]);
    expect(res.structuredContent.textMatchCount).toBe(29);
    expect(res.text).toContain("Hades (2018)");
    expect(res.text).toContain("Hades II (2025)");
    expect(res.text).toContain(`${SITE}/gameData.php?id=534`);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/search.php?t=Hades`]);
  });

  it("returns screen types with IDs for 'inventory'", async () => {
    const h = await createTestServer();

    const res = await h.callTool("search", { query: "inventory" });

    expect(res.isError).toBe(false);
    expect(res.structuredContent.screenTypes).toEqual([
      { id: 100, name: "Inventory", url: `${SITE}/?set=1&scrn=100` },
      { id: 71, name: "Inventory: Browse", url: `${SITE}/?set=1&scrn=71` },
      { id: 70, name: "Inventory (Transfer)", url: `${SITE}/?set=1&scrn=70` },
      { id: 77, name: "Inventory: Inspect Item", url: `${SITE}/?set=1&scrn=77` },
      { id: 68, name: "Inventory: Home & Directory", url: `${SITE}/?set=1&scrn=68` },
    ]);
    expect(res.structuredContent.games).toEqual([
      expect.objectContaining({ id: 2011, name: "Inventory Hero", year: 2022 }),
    ]);
    expect(res.structuredContent.textMatchCount).toBe(2303);
    expect(res.text).toContain("Inventory: Browse [screenType 71]");
  });

  it("returns the Pixel UI-style filter value for 'pixel'", async () => {
    const h = await createTestServer();

    const res = await h.callTool("search", { query: "pixel" });

    expect(res.isError).toBe(false);
    expect(res.structuredContent.filters).toEqual([
      { dimension: "ui_style", id: 103, name: "Pixel", url: `${SITE}/?set=1&tag=103` },
    ]);
    expect(res.structuredContent.games.map((g: { name: string }) => g.name)).toEqual([
      "PixelJunk Shooter Ultimate",
      "Final Fantasy Pixel Remaster",
      "Final Fantasy III Pixel Remaster",
    ]);
  });

  it("returns colour suggestions for 'ff0000' even though the site answers HTTP 500", async () => {
    const h = await createTestServer();

    const res = await h.callTool("search", { query: "ff0000" });

    expect(res.isError).toBe(false);
    expect(res.structuredContent.colours).toEqual([
      { kind: "hex", hexFilter: "ff0000-1-0", label: "#ff0000", url: `${SITE}/?set=1&hex=ff0000-1-0` },
      { kind: "group", hexFilter: "1-1-0", label: "Red (Neon)", url: `${SITE}/?set=1&hex=1-1-0` },
    ]);
    expect(res.text).toContain("Red (Neon)");
  });

  it("strips '#' from hex colour queries before asking the site", async () => {
    const h = await createTestServer();

    const res = await h.callTool("search", { query: "#ff0000" });

    expect(res.isError).toBe(false);
    expect(res.structuredContent.query).toBe("ff0000");
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/search.php?t=ff0000`]);
  });

  it("reports no matches as an empty result, not an error", async () => {
    const h = await createTestServer();

    const res = await h.callTool("search", { query: "qxzjvwk" });

    expect(res.isError).toBe(false);
    expect(res.structuredContent).toMatchObject({
      games: [],
      series: [],
      screenTypes: [],
      filters: [],
      colours: [],
      textMatchCount: 0,
    });
    expect(res.text).toContain("No games, series, categories, colours or screenshot text matched");
  });

  describe("failures", () => {
    const HADES = `${SITE}/search.php?t=Hades`;

    it("turns changed markup into a tool error naming the URL, not an empty result", async () => {
      const h = await createTestServer();
      h.site.alter(HADES, (html) => html.replaceAll("search_result", "searchHit"));

      const res = await h.callTool("search", { query: "Hades" });

      expect(res.isError).toBe(true);
      expect(res.text).toContain(HADES);
      expect(res.text).toMatch(/markup/i);
    });

    it("turns rows with unrecognised labels into a tool error naming the URL", async () => {
      const h = await createTestServer();
      h.site.alter(HADES, (html) =>
        html.replace(/<div>(\d+ RESULTS|\d{4}|SERIES)<\/div>/g, "<div>?</div>").replaceAll("gameData.php", "game.php"),
      );

      const res = await h.callTool("search", { query: "Hades" });

      expect(res.isError).toBe(true);
      expect(res.text).toContain(HADES);
      expect(res.text).toMatch(/markup/i);
    });

    it("turns a game row without a numeric ID into a tool error naming the URL", async () => {
      const h = await createTestServer();
      h.site.alter(HADES, (html) => html.replace("gameData.php?id=534", "gameData.php?slug=hades"));

      const res = await h.callTool("search", { query: "Hades" });

      expect(res.isError).toBe(true);
      expect(res.text).toContain(HADES);
    });

    it("reports a Cloudflare challenge as the site blocking this client", async () => {
      const h = await createTestServer();
      h.site.enqueue(HADES, responses.challenge());

      const res = await h.callTool("search", { query: "Hades" });

      expect(res.isError).toBe(true);
      expect(res.text).toMatch(/blocked this client/);
      expect(res.text).toContain(HADES);
    });

    it("reports an HTTP error status with the URL", async () => {
      const h = await createTestServer();
      h.site.enqueue(HADES, responses.serverError(502));

      const res = await h.callTool("search", { query: "Hades" });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("HTTP 502");
      expect(res.text).toContain(HADES);
    });

    it("reports a network failure with the URL", async () => {
      const h = await createTestServer();
      h.site.enqueue(HADES, responses.networkError("ECONNRESET"));

      const res = await h.callTool("search", { query: "Hades" });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("ECONNRESET");
      expect(res.text).toContain(HADES);
    });
  });

  it("cannot reach the real site from `npm test` (production transport is disabled)", async () => {
    const h = await createTestServer({ transport: createHttpsTransport({ userAgent: "test" }) });

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(true);
    expect(res.text).toContain("Network access is disabled");
  });
});
