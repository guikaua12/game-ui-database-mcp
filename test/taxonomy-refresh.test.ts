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
});
