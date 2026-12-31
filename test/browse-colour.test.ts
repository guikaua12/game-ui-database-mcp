import { describe, expect, it } from "vitest";
import { responses, type FakeResponse } from "./support/fake-site.js";
import { createTestServer, type TestServer } from "./support/harness.js";

const SITE = "https://www.gameuidatabase.com";
const RED = { dimension: "colour_hue", id: 1, name: "Red", path: "Red" };
const DARK = { dimension: "colour_shade", id: 10, name: "Dark", path: "Dark" };
const NEON = { dimension: "colour_shade", id: 1, name: "Neon", path: "Neon" };
const ACCENT = { dimension: "colour_accent", id: 1, name: "Accent colours only" };
const LOOKUP = `${SITE}/tooltip_getColourInfo.php?hex=840401`;
const RED_DARK = `${SITE}/?set=1&hex=1-10-0`;

/** A recorded real listing body, served under another URL the test asserts on. */
function fixtureAsResponse(h: TestServer, url: string): FakeResponse {
  const fx = h.site.fixture(url);
  return { status: fx.meta.status, headers: { ...fx.meta.headers }, body: fx.body.toString("utf8") };
}

describe("colour filter", () => {
  it("turns a hex code into its hue and shade through the site's colour lookup", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_screens", { colour: { hex: "#840401" } });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([LOOKUP, RED_DARK]);
    expect(res.structuredContent.total).toBe(2116);
    expect(res.structuredContent.items).toHaveLength(50);
    expect(res.structuredContent.appliedFilters).toEqual([RED, DARK]);
    expect(res.structuredContent.siteUrl).toBe(RED_DARK);
    expect(res.text).toContain("Red [colour_hue 1], Dark [colour_shade 10]");
  });

  it("caches the colour lookup with the listing, and asks again on refresh", async () => {
    const h = await createTestServer();

    await h.callTool("browse_screens", { colour: { hex: "#840401" } });
    const cached = await h.callTool("browse_screens", { colour: { hex: "#840401" } });
    const refreshed = await h.callTool("browse_screens", { colour: { hex: "#840401" }, refresh: true });

    expect(cached.structuredContent.appliedFilters).toEqual([RED, DARK]);
    expect(refreshed.structuredContent.appliedFilters).toEqual([RED, DARK]);
    expect(h.site.requests.map((r) => r.url)).toEqual([LOOKUP, RED_DARK, LOOKUP, RED_DARK]);
  });

  it("accepts the hex code without '#', in upper case", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_screens", { colour: { hex: "840401".toUpperCase() } });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([LOOKUP, RED_DARK]);
  });

  it("sends a hue and shade given by name, or by ID, as hex=<hue>-<shade>-0", async () => {
    const h = await createTestServer();

    const byName = await h.callTool("browse_screens", { colour: { hue: "red", shade: "Dark" } });
    const byId = await h.callTool("browse_screens", { colour: { hue: 1, shade: 10 } });

    for (const res of [byName, byId]) {
      expect(res.isError, res.text).toBe(false);
      expect(res.structuredContent.total).toBe(2116);
      expect(res.structuredContent.appliedFilters).toEqual([RED, DARK]);
    }
    // The second call is the same listing: a cache hit.
    expect(h.site.requests.map((r) => r.url)).toEqual([RED_DARK]);
  });

  it("uses the site's own hue link (shade 1, Neon) for a hue without a shade, and says so", async () => {
    const h = await createTestServer();
    const url = `${SITE}/?set=1&hex=1-1-0`;
    h.site.always(url, fixtureAsResponse(h, RED_DARK));

    const res = await h.callTool("browse_screens", { colour: { hue: "Red" } });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([url]);
    expect(res.structuredContent.appliedFilters).toEqual([RED, NEON]);
  });

  it("sets the accent flag with accentOnly", async () => {
    const h = await createTestServer();
    const url = `${SITE}/?set=1&hex=1-10-1`;
    h.site.always(url, fixtureAsResponse(h, RED_DARK));

    const named = await h.callTool("browse_screens", { colour: { hue: "Red", shade: "Dark", accentOnly: true } });
    const looked = await h.callTool("browse_screens", { colour: { hex: "#840401", accentOnly: true } });

    for (const res of [named, looked]) {
      expect(res.isError, res.text).toBe(false);
      expect(res.structuredContent.appliedFilters).toEqual([RED, DARK, ACCENT]);
      expect(res.structuredContent.siteUrl).toBe(url);
    }
    // Both resolve to the same listing: the second is a cache hit after the lookup.
    expect(h.site.requests.map((r) => r.url)).toEqual([url, LOOKUP]);
  });

  it("searches the hex code itself with exact (the site's 'Search for #hex'), without a lookup", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_screens", { colour: { hex: "#840401", exact: true } });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=1&hex=840401-1-2`]);
    expect(res.structuredContent.total).toBe(654);
    expect(res.structuredContent.appliedFilters).toEqual([{ dimension: "colour_hex", name: "#840401" }]);
  });

  it("narrows an exact hex search to accent colours", async () => {
    const h = await createTestServer();

    const res = await h.callTool("browse_screens", { colour: { hex: "#840401", exact: true, accentOnly: true } });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=1&hex=840401-1-1`]);
    expect(res.structuredContent.total).toBe(262);
    expect(res.structuredContent.appliedFilters).toEqual([{ dimension: "colour_hex", name: "#840401" }, ACCENT]);
  });

  it("keeps different colour queries apart (no cache mix-up)", async () => {
    const h = await createTestServer();

    const any = await h.callTool("browse_screens", { colour: { hex: "#840401", exact: true } });
    const accent = await h.callTool("browse_screens", { colour: { hex: "#840401", exact: true, accentOnly: true } });

    expect(any.structuredContent.total).toBe(654);
    expect(accent.structuredContent.total).toBe(262);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/?set=1&hex=840401-1-2`, `${SITE}/?set=1&hex=840401-1-1`]);
  });

  it("expands a three-digit hex code", async () => {
    const h = await createTestServer();
    const url = `${SITE}/?set=1&hex=aabbcc-1-2`;
    h.site.always(url, fixtureAsResponse(h, `${SITE}/?set=1&hex=840401-1-2`));

    const res = await h.callTool("browse_screens", { colour: { hex: "#ABC", exact: true } });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([url]);
    expect(res.structuredContent.appliedFilters).toEqual([{ dimension: "colour_hex", name: "#aabbcc" }]);
  });

  it("pages through a colour listing with a cursor that keeps the colour", async () => {
    const h = await createTestServer();
    const exactUrl = `${SITE}/?set=1&hex=840401-1-1`;

    const first = await h.callTool("browse_screens", { colour: { hex: "#840401" }, limit: 20 });
    const second = await h.callTool("browse_screens", { cursor: first.structuredContent.nextCursor, limit: 20 });
    const exact1 = await h.callTool("browse_screens", { colour: { hex: "#840401", exact: true, accentOnly: true }, limit: 25 });
    const exact2 = await h.callTool("browse_screens", { cursor: exact1.structuredContent.nextCursor, limit: 25 });

    for (const res of [first, second, exact1, exact2]) expect(res.isError, res.text).toBe(false);
    expect(second.structuredContent.total).toBe(2116);
    expect(second.structuredContent.appliedFilters).toEqual([RED, DARK]);
    expect(second.structuredContent.siteUrl).toBe(RED_DARK);
    expect(second.text).toContain("showing 21-40.");
    expect(exact2.structuredContent.total).toBe(262);
    expect(exact2.structuredContent.appliedFilters).toEqual([{ dimension: "colour_hex", name: "#840401" }, ACCENT]);
    expect(exact2.text).toContain("showing 26-50.");
    // Page 1 of each listing once; the cursor pages come from the cache (no second lookup either).
    expect(h.site.requests.map((r) => r.url)).toEqual([LOOKUP, RED_DARK, exactUrl]);
  });

  it("filters browse_games by colour too", async () => {
    const h = await createTestServer();
    const url = `${SITE}/?set=0&hex=1-10-0`;
    h.site.always(url, fixtureAsResponse(h, `${SITE}/?set=0`));

    const res = await h.callTool("browse_games", { colour: { hue: "Red", shade: "Dark" } });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([url]);
    expect(res.structuredContent.appliedFilters).toEqual([RED, DARK]);
    expect(res.structuredContent.siteUrl).toBe(url);
  });

  it("puts hex between tag and text, the site's canonical order", async () => {
    const h = await createTestServer();
    const url = `${SITE}/?set=1&scrn=71&sort=3&series=167&tag=9,15&hex=1-10-0&text=game%20over`;
    h.site.always(url, fixtureAsResponse(h, RED_DARK));

    const res = await h.callTool("browse_screens", {
      text: "game over",
      colour: { shade: "Dark", hue: "Red" },
      tags: [15, 9],
      series: 167,
      sort: "Z-A",
      screenType: 71,
    });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([url]);
    expect(res.structuredContent.appliedFilters.map((f: { dimension: string }) => f.dimension)).toEqual([
      "screen_type",
      "genre",
      "genre",
      "series",
      "colour_hue",
      "colour_shade",
      "text",
      "sort",
    ]);
  });

  it("rejects an invalid hex code, an unknown hue and bad combinations without asking the site", async () => {
    const h = await createTestServer();
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ hex: "#84040" }, /not a hex colour/],
      [{ hex: "red" }, /not a hex colour/],
      [{ hex: "#gg0401" }, /not a hex colour/],
      [{ hue: "Mauve" }, /matches "Mauve"/],
      [{ hue: "Red", shade: "Sparkly" }, /matches "Sparkly"/],
      [{ hue: "Red", shade: "Pastel" }, /Did you mean:\n- Bright Pastel \(colour_shade 4\)/],
      [{ hue: "Red", hex: "#840401" }, /either a hue .* or a hex code, not both/],
      [{}, /needs a hue .* or a hex code/],
      [{ accentOnly: true }, /needs a hue .* or a hex code/],
      [{ hex: "#840401", shade: "Dark" }, /shade goes with a hue/],
      [{ hue: "Red", exact: true }, /exact needs a hex code/],
    ];

    for (const [colour, message] of cases) {
      const res = await h.callTool("browse_screens", { colour });

      expect(res.isError, JSON.stringify(colour)).toBe(true);
      expect(res.text).toMatch(message);
    }
    expect(h.site.requests).toEqual([]);
  });

  it("reports a colour lookup that is not JSON as a markup change", async () => {
    const h = await createTestServer();
    h.site.always(LOOKUP, responses.html("<html>nope</html>"));

    const res = await h.callTool("browse_screens", { colour: { hex: "#840401" } });

    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/Could not read the response from .*tooltip_getColourInfo\.php\?hex=840401/);
    expect(h.site.requests).toHaveLength(1);
  });
});
