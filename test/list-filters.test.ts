import { describe, expect, it } from "vitest";
import { createTestServer } from "./support/harness.js";

describe("list_filters", () => {
  it("lists every dimension with its URL parameter and value count, without touching the site", async () => {
    const h = await createTestServer();

    const res = await h.callTool("list_filters");

    expect(res.isError).toBe(false);
    const dims = res.structuredContent.dimensions.map((d: any) => [d.key, d.param, d.valueCount]);
    expect(dims).toEqual([
      ["screen_type", "scrn", 189],
      ["platform", "plat", 5],
      ["genre", "tag", 22],
      ["game_aesthetic", "tag", 5],
      ["camera", "tag", 5],
      ["theme", "tag", 25],
      ["age_rating", "tag", 9],
      ["controls_display", "tag", 17],
      ["ui_style", "tag", 9],
      ["ui_elements", "tag", 11],
      ["shape_pattern", "tag", 18],
      ["material_texture", "tag", 14],
      ["video_transition", "tag", 11],
      ["video_animation", "tag", 6],
      ["colour_hue", "hex", 16],
      ["colour_shade", "hex", 19],
      ["sort", "sort", 6],
    ]);
    // The overview stays compact: values only come with a dimension or a query.
    expect(res.structuredContent.dimensions[0].values).toBeUndefined();
    expect(res.text).toContain("screen_type (scrn, 189 values)");
    expect(res.text).toContain("genre (tag, 22 values)");
    expect(h.site.requests).toEqual([]);
  });
});
