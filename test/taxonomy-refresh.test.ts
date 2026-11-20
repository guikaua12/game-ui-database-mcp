/**
 * Live taxonomy refresh (ticket #13). The bundled snapshot counts as a taxonomy cache
 * entry fetched on its `capturedAt` date; once that (or a later homepage parse) is 7 days
 * old, the next tool that needs the taxonomy parses the filter menus of the live homepage
 * and overlays them on the bundled snapshot. Any failure keeps the bundled snapshot.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { responses } from "./support/fake-site.js";
import { createTestServer, type TestServer } from "./support/harness.js";

const HOME = "https://www.gameuidatabase.com/";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MINIMAP = '<a class="animsition-link" href="index.php?&scrn=135">Minimap</a>';
const QUEST_BOARD = '<a class="animsition-link" href="index.php?&scrn=208">Quest Board</a>';

let stderr: MockInstance;
beforeEach(() => {
  stderr = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  stderr.mockRestore();
});

/** Move the fake clock past the 7-day freshness of the bundled snapshot. */
async function expireBundledTaxonomy(h: TestServer): Promise<void> {
  const res = await h.callTool("list_filters");
  const capturedAt = Date.parse(res.structuredContent.taxonomy.capturedAt);
  h.clock.advance(Math.max(0, capturedAt + 7 * DAY - h.clock.now()) + HOUR);
}

function screenTypeTree(res: { structuredContent: any }) {
  return res.structuredContent.dimensions[0].tree;
}

describe("live taxonomy refresh", () => {
  it("shows a screen type added to the homepage menus once the cached taxonomy expires", async () => {
    const h = await createTestServer();
    h.site.alter(HOME, (body) => body.replaceAll(MINIMAP, `${MINIMAP}\n    ${QUEST_BOARD}`));

    const before = await h.callTool("list_filters", { dimension: "screen_type" });
    await expireBundledTaxonomy(h);
    const after = await h.callTool("list_filters", { dimension: "screen_type" });

    expect(before.text).not.toContain("Quest Board");
    expect(after.isError, after.text).toBe(false);
    const hud = screenTypeTree(after).find((g: any) => g.name === "HUD: Info & Notifications");
    const goal = hud.children.find((s: any) => s.name === "Goal & Navigation");
    expect(goal.children.map((n: any) => n.id)).toContain(208);
    expect(after.text).toContain("- Quest Board [208]");
    expect(after.structuredContent.dimensions[0].valueCount).toBe(before.structuredContent.dimensions[0].valueCount + 1);
    expect(h.site.requests.map((r) => r.url)).toEqual([HOME]);
  });

  it("changes nothing but the capture date when the homepage matches the bundled snapshot", async () => {
    const h = await createTestServer();
    const views = async () => {
      const overview = await h.callTool("list_filters");
      const dims = overview.structuredContent.dimensions.map((d: any) => d.key);
      return [overview, ...(await Promise.all(dims.map((dimension: string) => h.callTool("list_filters", { dimension }))))];
    };

    const before = await views();
    await expireBundledTaxonomy(h);
    const after = await views();

    expect(h.site.requests.map((r) => r.url)).toEqual([HOME]);
    const capturedAt = new Date(h.clock.now()).toISOString().slice(0, 10);
    expect(after[0]!.structuredContent.taxonomy.capturedAt).toBe(capturedAt);
    expect(after).toHaveLength(before.length);
    after.forEach((res, i) => {
      const { taxonomy: _a, ...afterContent } = res.structuredContent;
      const { taxonomy: _b, ...beforeContent } = before[i]!.structuredContent;
      expect(afterContent).toEqual(beforeContent);
      expect(res.text.replace(capturedAt, "DATE")).toBe(before[i]!.text.replace(_b.capturedAt, "DATE"));
    });
  });

  it("keeps the refreshed taxonomy for 7 days, across restarts, then reads the homepage again", async () => {
    const h = await createTestServer();
    h.site.alter(HOME, (body) => body.replaceAll(MINIMAP, `${MINIMAP}
    ${QUEST_BOARD}`));
    await expireBundledTaxonomy(h);
    await h.callTool("list_filters");

    h.clock.advance(6 * DAY);
    const h2 = await h.restart();
    const resolved = await h2.callTool("list_filters", { resolve: { screenType: "quest board" } });
    expect(resolved.structuredContent.resolved.screenType).toMatchObject({ id: 208, name: "Quest Board", known: true });
    expect(h.site.requestsTo(HOME)).toHaveLength(1);

    h.clock.advance(2 * DAY);
    await h2.callTool("list_filters");
    expect(h.site.requestsTo(HOME)).toHaveLength(2);
  });

  it("refreshes once per 7 days with the disk cache off too", async () => {
    const h = await createTestServer({ env: { GAMEUI_CACHE: "off" } });
    h.site.alter(HOME, (body) => body.replaceAll(MINIMAP, `${MINIMAP}
    ${QUEST_BOARD}`));
    await expireBundledTaxonomy(h);

    const first = await h.callTool("list_filters", { query: "quest board" });
    const second = await h.callTool("list_filters", { query: "quest board" });

    expect(first.structuredContent.matches.map((m: any) => m.id)).toEqual([208]);
    expect(second.structuredContent.matches.map((m: any) => m.id)).toEqual([208]);
    expect(h.site.requestsTo(HOME)).toHaveLength(1);
  });

  it("does not add a tag the homepage lists under another tag menu as a second value", async () => {
    const h = await createTestServer();
    // Tag 13 (genre Roguelike) also listed in the Theme menu.
    h.site.alter(HOME, (body) =>
      body.replaceAll(
        `<div onclick="window.location.href='index.php?&tag=59'"`,
        `<div onclick="window.location.href='index.php?&tag=13'"><span>Roguelike</span></div>
<div onclick="window.location.href='index.php?&tag=59'"`,
      ),
    );
    const before = await h.callTool("list_filters", { dimension: "theme" });
    await expireBundledTaxonomy(h);

    const theme = await h.callTool("list_filters", { dimension: "theme" });
    const resolved = await h.callTool("list_filters", { resolve: { tags: [13, "Roguelike"] } });

    expect(h.site.requestsTo(HOME)).toHaveLength(1);
    expect(theme.structuredContent.dimensions[0].values).toEqual(before.structuredContent.dimensions[0].values);
    expect(resolved.isError, resolved.text).toBe(false);
    expect(resolved.structuredContent.resolved.tags.map((t: any) => [t.dimension, t.id])).toEqual([
      ["genre", 13],
      ["genre", 13],
    ]);
  });

  it("adds a new label of a known value as an alternative name", async () => {
    const h = await createTestServer();
    h.site.alter(HOME, (body) =>
      body.replaceAll('href="index.php?&scrn=44">Pause</a>', 'href="index.php?&scrn=44">Pause Menu</a>'),
    );
    await expireBundledTaxonomy(h);

    const res = await h.callTool("list_filters", { resolve: { screenType: "Pause Menu" } });
    const old = await h.callTool("list_filters", { resolve: { screenType: "Pause" } });

    expect(res.structuredContent.resolved.screenType).toMatchObject({ id: 44, name: "Pause", matchedBy: "alias" });
    expect(old.structuredContent.resolved.screenType).toMatchObject({ id: 44, matchedBy: "name" });
  });
});

describe("refresh failures keep the bundled taxonomy", () => {
  const failures = {
    "a page without the filter menus": responses.html("<html><body><h1>Down for maintenance</h1></body></html>"),
    "implausibly few values": (() => ({ alter: (body: string) => body.replace(/scrn=\d+/g, "scrn=") }))(),
    "a Cloudflare challenge": responses.challenge(),
    "a network error": responses.networkError("ECONNRESET"),
    "an HTTP 500": responses.serverError(500),
  };

  for (const [failure, response] of Object.entries(failures)) {
    it(`returns the bundled taxonomy after ${failure}, logs it, and does not refetch on every call`, async () => {
      const h = await createTestServer();
      if ("alter" in response) h.site.alter(HOME, response.alter);
      else h.site.always(HOME, response);
      const bundled = await h.callTool("list_filters", { dimension: "screen_type" });
      await expireBundledTaxonomy(h);

      const res = await h.callTool("list_filters", { dimension: "screen_type" });
      const again = await h.callTool("list_filters", { resolve: { screenType: "Minimap" } });

      expect(res.isError, res.text).toBe(false);
      expect(res.structuredContent).toEqual(bundled.structuredContent);
      expect(res.text).toBe(bundled.text);
      expect(again.structuredContent.resolved.screenType).toMatchObject({ id: 135 });
      expect(h.site.requestsTo(HOME)).toHaveLength(1);
      expect(stderr).toHaveBeenCalledTimes(1);
      expect(String(stderr.mock.calls[0]![0])).toMatch(/using the bundled snapshot/);
    });
  }

  it("tries the homepage again 6 hours after a failure", async () => {
    const h = await createTestServer();
    h.site.enqueue(HOME, responses.networkError("ETIMEDOUT"));
    h.site.alter(HOME, (body) => body.replaceAll(MINIMAP, `${MINIMAP}
    ${QUEST_BOARD}`));
    await expireBundledTaxonomy(h);
    const failed = await h.callTool("list_filters", { query: "quest board" });

    h.clock.advance(5 * HOUR);
    await h.callTool("list_filters");
    expect(h.site.requestsTo(HOME)).toHaveLength(1);
    h.clock.advance(2 * HOUR);
    const refreshed = await h.callTool("list_filters", { query: "quest board" });

    expect(failed.structuredContent.matches).toEqual([]);
    expect(refreshed.structuredContent.matches.map((m: any) => m.id)).toEqual([208]);
    expect(h.site.requestsTo(HOME)).toHaveLength(2);
  });

  it("serves the expired homepage menus when the site is unreachable at the next refresh", async () => {
    const h = await createTestServer();
    h.site.alter(HOME, (body) => body.replaceAll(MINIMAP, `${MINIMAP}
    ${QUEST_BOARD}`));
    await expireBundledTaxonomy(h);
    await h.callTool("list_filters");
    h.clock.advance(8 * DAY);
    h.site.always(HOME, responses.networkError("ECONNREFUSED"));

    const res = await h.callTool("list_filters", { query: "quest board" });
    await h.callTool("list_filters");

    expect(res.structuredContent.matches.map((m: any) => m.id)).toEqual([208]);
    expect(h.site.requestsTo(HOME)).toHaveLength(2);
  });

  it("lets browse tools resolve a refreshed value while the homepage request precedes the listing", async () => {
    const h = await createTestServer();
    h.site.alter(HOME, (body) => body.replaceAll(MINIMAP, `${MINIMAP}
    ${QUEST_BOARD}`));
    await expireBundledTaxonomy(h);

    const res = await h.callTool("browse_screens", { screenType: "Inventory: Browse" });

    expect(res.isError, res.text).toBe(false);
    expect(h.site.requests.map((r) => r.url)).toEqual([HOME, "https://www.gameuidatabase.com/?set=1&scrn=71"]);
  });
});
