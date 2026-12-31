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

  it("links to gameuidatabase.com in every mode", async () => {
    const h = await createTestServer();

    for (const args of [{}, { dimension: "genre" }, { query: "inventory" }, { resolve: { tags: ["RPG"] } }]) {
      const res = await h.callTool("list_filters", args);

      expect(res.isError, res.text).toBe(false);
      expect(res.text, JSON.stringify(args)).toMatch(/Source: https:\/\/www\.gameuidatabase\.com\/ \(unofficial MCP\)/);
      expect(res.structuredContent.siteUrl).toBe("https://www.gameuidatabase.com/");
    }
    expect(h.site.requests).toEqual([]);
  });

  it("returns screen types as the site's menu tree: group > section > dropdown > item", async () => {
    const h = await createTestServer();

    const res = await h.callTool("list_filters", { dimension: "screen_type" });

    expect(res.isError).toBe(false);
    const [dim] = res.structuredContent.dimensions;
    expect(dim).toMatchObject({ key: "screen_type", param: "scrn", valueCount: 189 });
    expect(dim.tree.map((g: any) => g.name)).toEqual([
      "Screen Categories",
      "Title & System Menus",
      "Game States",
      "Stats and Resources",
      "Information",
      "Meta-Game Features",
      "HUD: Info & Notifications",
      "Gameplay & Controls",
      "Not in site menus",
    ]);
    expect(dim.tree[0].children.map((n: any) => n.id)).toEqual([901, 903, 904, 905, 906, 907]);
    const stats = dim.tree.find((g: any) => g.name === "Stats and Resources");
    const resources = stats.children.find((s: any) => s.name === "Resource Management");
    const inventory = resources.children.find((d: any) => d.name === "Inventory");
    expect(inventory.children).toEqual([
      { id: 100, name: "All Inventory", aliases: ["Inventory"] },
      { id: 71, name: "Browse", aliases: ["Inventory: Browse", "Inventory"] },
      { id: 70, name: "Transfer", aliases: ["Inventory (Transfer)"] },
      { id: 77, name: "Inspect Item", aliases: ["Inventory: Inspect Item"] },
    ]);
    const modals = dim.tree[1].children.find((s: any) => s.name === "Modals and Overlays");
    expect(modals.children.find((d: any) => d.name === "Modals & Popups").children[0]).toMatchObject({
      id: 902,
      name: "All Modals & Popups",
    });
    expect(res.text).toContain("Inventory:\n");
    expect(res.text).toContain("- Browse [71]");
  });

  it("accepts a dimension by label and lists flat values with IDs", async () => {
    const h = await createTestServer();

    const res = await h.callTool("list_filters", { dimension: "Genre" });

    const [dim] = res.structuredContent.dimensions;
    expect(dim).toMatchObject({ key: "genre", param: "tag", valueCount: 22 });
    expect(dim.values).toContainEqual({ id: 13, name: "Roguelike", path: "Roguelike" });
    expect(dim.values).toContainEqual({ id: 9, name: "RPG", path: "RPG" });
    expect(res.text).toContain("- Roguelike [13]");
  });

  it("lists the 17 controls/display values and the 6 sort orders", async () => {
    const h = await createTestServer();

    const controls = await h.callTool("list_filters", { dimension: "controls_display" });
    const sort = await h.callTool("list_filters", { dimension: "sort" });

    expect(controls.structuredContent.dimensions[0].values.map((v: any) => v.id).sort((a: number, b: number) => a - b)).toEqual([
      80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96,
    ]);
    expect(controls.structuredContent.dimensions[0].values).toContainEqual({
      id: 94,
      name: "Portrait",
      path: "Display › Portrait",
    });
    expect(sort.structuredContent.dimensions[0].values.map((v: any) => [v.id, v.name])).toEqual([
      [0, "A-Z"],
      [1, "Recently Added"],
      [2, "Release Date (Newest)"],
      [3, "Z-A"],
      [4, "Release Date (Oldest)"],
      [5, "Meta Score"],
    ]);
  });

  it("rejects an unknown dimension, naming the valid ones", async () => {
    const h = await createTestServer();

    const res = await h.callTool("list_filters", { dimension: "flavour" });

    expect(res.isError).toBe(true);
    expect(res.text).toContain('Unknown dimension "flavour"');
    expect(res.text).toContain("screen_type, platform, genre");
  });

  it("finds the inventory screen types with their paths for query 'inventory'", async () => {
    const h = await createTestServer();

    const res = await h.callTool("list_filters", { query: "inventory" });

    expect(res.isError).toBe(false);
    expect(res.structuredContent.matches.map((m: any) => [m.dimension, m.id, m.path])).toEqual([
      ["screen_type", 100, "Stats and Resources › Resource Management › Inventory › All Inventory"],
      ["screen_type", 71, "Stats and Resources › Resource Management › Inventory › Browse"],
      ["screen_type", 70, "Stats and Resources › Resource Management › Inventory › Transfer"],
      ["screen_type", 77, "Stats and Resources › Resource Management › Inventory › Inspect Item"],
      ["screen_type", 68, "Not in site menus › Inventory: Home & Directory"],
    ]);
    expect(res.structuredContent.matches[1]).toMatchObject({ param: "scrn", name: "Browse" });
    expect(res.text).toContain("Stats and Resources › Resource Management › Inventory › Browse [screen_type 71, scrn]");
    expect(h.site.requests).toEqual([]);
  });

  it("matches queries regardless of case and punctuation, within one dimension if asked", async () => {
    const h = await createTestServer();

    const res = await h.callTool("list_filters", { query: "HAND painted" });
    const scoped = await h.callTool("list_filters", { query: "browse", dimension: "screen_type" });
    const none = await h.callTool("list_filters", { query: "qxzjvwk" });

    expect(res.structuredContent.matches.map((m: any) => [m.dimension, m.id])).toEqual([["ui_style", 106]]);
    expect(scoped.structuredContent.matches.map((m: any) => m.id)).toEqual([71, 85, 89, 180, 194, 114, 130]);
    expect(none.isError).toBe(false);
    expect(none.structuredContent.matches).toEqual([]);
    expect(none.text).toContain('No filter value matches "qxzjvwk"');
  });

  describe("resolve (the resolver the browse tools use)", () => {
    it("resolves names case- and punctuation-insensitively, aliases and near misses", async () => {
      const h = await createTestServer();

      const res = await h.callTool("list_filters", {
        resolve: { tags: ["roguelike", "Rogue-like", "ROGUE LIKE", "Roguelite"] },
      });

      expect(res.isError).toBe(false);
      expect(res.structuredContent.resolved.tags).toEqual([
        { input: "roguelike", dimension: "genre", param: "tag", id: 13, name: "Roguelike", path: "Roguelike", matchedBy: "name", known: true },
        { input: "Rogue-like", dimension: "genre", param: "tag", id: 13, name: "Roguelike", path: "Roguelike", matchedBy: "name", known: true },
        { input: "ROGUE LIKE", dimension: "genre", param: "tag", id: 13, name: "Roguelike", path: "Roguelike", matchedBy: "name", known: true },
        { input: "Roguelite", dimension: "genre", param: "tag", id: 13, name: "Roguelike", path: "Roguelike", matchedBy: "fuzzy", known: true },
      ]);
      expect(res.text).toContain('tags "Roguelite" → Roguelike [genre 13, tag=13] (closest match)');
    });

    it("resolves tags across every tag dimension, and accepts IDs", async () => {
      const h = await createTestServer();

      const res = await h.callTool("list_filters", {
        resolve: { tags: ["RPG", "fantasy", "Hand-Painted", 103, "122"] },
      });

      expect(res.structuredContent.resolved.tags.map((r: any) => [r.dimension, r.id, r.name, r.matchedBy])).toEqual([
        ["genre", 9, "RPG", "name"],
        ["theme", 62, "Fantasy", "name"],
        ["ui_style", 106, "Hand-Painted", "name"],
        ["ui_style", 103, "Pixel", "id"],
        ["ui_elements", 122, "Diegetic", "id"],
      ]);
    });

    it("resolves screen types by name, qualified name, alias or ID", async () => {
      const h = await createTestServer();

      const resolveScreenType = async (screenType: string | number) =>
        (await h.callTool("list_filters", { resolve: { screenType } })).structuredContent.resolved.screenType;

      expect(await resolveScreenType("Inventory: Browse")).toMatchObject({ id: 71, param: "scrn", name: "Browse" });
      expect(await resolveScreenType("inventory › browse")).toMatchObject({ id: 71 });
      expect(await resolveScreenType("Buying & Trading Browse")).toMatchObject({ id: 85 });
      expect(await resolveScreenType(71)).toMatchObject({ id: 71, matchedBy: "id" });
      expect(await resolveScreenType("Minimap")).toMatchObject({ id: 135, matchedBy: "name" });
      expect(await resolveScreenType("All Gameplay & HUDs")).toMatchObject({ id: 904 });
      // The site's own image label "Inventory" is All Inventory; the curated shorthand for 71 loses.
      expect(await resolveScreenType("Inventory")).toMatchObject({ id: 100, name: "All Inventory", matchedBy: "alias" });
    });

    it("resolves platform, sort and colour names", async () => {
      const h = await createTestServer();

      const res = await h.callTool("list_filters", {
        resolve: { platform: "vr", sort: "Meta score", hue: "red", shade: "light pastel" },
      });

      const r = res.structuredContent.resolved;
      expect([r.platform.id, r.platform.param, r.platform.name]).toEqual([4, "plat", "Virtual Reality"]);
      expect([r.sort.id, r.sort.param]).toEqual([5, "sort"]);
      expect([r.hue.id, r.hue.param, r.hue.dimension]).toEqual([1, "hex", "colour_hue"]);
      expect([r.shade.id, r.shade.dimension]).toEqual([5, "colour_shade"]);
    });

    it("errors on an ambiguous name, listing every candidate with its full path and ID", async () => {
      const h = await createTestServer();

      const res = await h.callTool("list_filters", { resolve: { screenType: "Browse" } });

      expect(res.isError).toBe(true);
      expect(res.text).toContain('"Browse" is ambiguous');
      expect(res.text).toContain("- Stats and Resources › Resource Management › Inventory › Browse (screen_type 71)");
      expect(res.text).toContain("- Stats and Resources › Resource Management › Buying & Trading › Browse (screen_type 85)");
      expect(res.text).toContain(
        "- Stats and Resources › Upgrades and Unlocks › Upgrading & Ranking Up › Browse (screen_type 89)",
      );
    });

    it("resolves a candidate line from an ambiguity error when passed back", async () => {
      const h = await createTestServer();

      const res = await h.callTool("list_filters", {
        resolve: { screenType: "Stats and Resources › Resource Management › Buying & Trading › Browse (screen_type 85)" },
      });

      expect(res.structuredContent.resolved.screenType).toMatchObject({ id: 85, name: "Browse" });
    });

    it("rejects a candidate line from another dimension instead of reusing its ID", async () => {
      const h = await createTestServer();

      const res = await h.callTool("list_filters", {
        resolve: { tags: ["Stats and Resources › Resource Management › Inventory › Browse (screen_type 71)"] },
      });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("No tag filter matches");
    });

    it("errors on an unknown name with near-miss suggestions", async () => {
      const h = await createTestServer();

      const shade = await h.callTool("list_filters", { resolve: { shade: "Pastel" } });
      const screen = await h.callTool("list_filters", { resolve: { screenType: "Weapon" } });
      const tag = await h.callTool("list_filters", { resolve: { tags: ["RPG", "Qxzjvwk"] } });

      expect(shade.isError).toBe(true);
      expect(shade.text).toContain('No colour shade matches "Pastel". Did you mean:');
      expect(shade.text).toContain("- Bright Pastel (colour_shade 4)");
      expect(shade.text).toContain("- Light Pastel (colour_shade 5)");
      expect(screen.isError).toBe(true);
      expect(screen.text).toContain(
        "- Gameplay & Controls › Overlay Menus › Item & Ability Menus › Weapon Wheel (screen_type 168)",
      );
      expect(tag.isError).toBe(true);
      expect(tag.text).toContain('No tag filter matches "Qxzjvwk".');
      expect(tag.text).toContain("list_filters");
    });

    it("passes through an ID the taxonomy does not know yet", async () => {
      const h = await createTestServer();

      const res = await h.callTool("list_filters", { resolve: { screenType: 250, tags: [999] } });

      expect(res.isError).toBe(false);
      expect(res.structuredContent.resolved.screenType).toMatchObject({
        dimension: "screen_type",
        param: "scrn",
        id: 250,
        known: false,
      });
      expect(res.structuredContent.resolved.tags[0]).toMatchObject({ param: "tag", id: 999, known: false });
      expect(res.text).toContain("scrn=250 (ID not in the taxonomy, passed through)");
    });

    it("rejects unknown IDs of the closed dimensions (platform, sort, colours)", async () => {
      const h = await createTestServer();

      const platform = await h.callTool("list_filters", { resolve: { platform: 9 } });
      const sort = await h.callTool("list_filters", { resolve: { sort: "99" } });

      expect(platform.isError).toBe(true);
      expect(platform.text).toContain('No platform matches "9"');
      expect(sort.isError).toBe(true);
    });
  });
});
