import { describe, expect, it } from "vitest";
import { createTestServer } from "./support/harness.js";

const SITE = "https://www.gameuidatabase.com";
const INSPECTOR_19649 = `${SITE}/galleryscript/inspector.php?id=19649`;

describe("get_screenshot_details", () => {
  it("returns the Hades title screen's palette, harmony, visual tags, screen types and OCR text", async () => {
    const h = await createTestServer();

    const res = await h.callTool("get_screenshot_details", { imageId: 19649 });

    expect(res.isError, res.text).toBe(false);
    const details = res.structuredContent;
    expect(details.imageId).toBe(19649);
    // The site's own shares: they cover only the swatches it lists, not the whole image (~16 %).
    expect(details.palette).toEqual([
      { hex: "091315", colourName: "Aqua", shadeName: "Dullest", hueId: 9, shadeId: 17, percent: 13.34, accent: false },
      { hex: "e5e5e5", hueId: 0, shadeId: 0, percent: 1.2, accent: false },
      { hex: "840401", colourName: "Red", shadeName: "Dark", hueId: 1, shadeId: 10, percent: 1.3, accent: true },
      { hex: "f1b645", colourName: "Orange", shadeName: "Pure", hueId: 4, shadeId: 2, percent: 0.1, accent: true },
    ]);
    expect(details.harmony).toBe("Near-Tetradic");
    expect(details.harmonyDescription).toBe("Colours are on the corners of the colour wheel.");
    expect(details.visualTags).toEqual([
      { id: 133, dimension: "ui_elements", description: "These menu elements are arranged in a list." },
    ]);
    expect(details.screenTypes).toEqual([
      { id: 1, name: "Title Screen", description: "A small menu or button prompt, placed alongside the game's logo." },
      {
        id: 2,
        name: "Mode & Screen Select",
        description: "Menus that allow the player to select the game mode/game type, and any additional features.",
      },
    ]);
    expect(details.text).toBe("HADES\nPLAY\nOPTIONS\nCROSS-SAVES\nSUPERGIANT\nGAMES");

    expect(res.text).toContain("Near-Tetradic");
    expect(res.text).toContain("#091315");
    expect(res.text).toContain("Title Screen");
    expect(res.text).toContain("HADES PLAY OPTIONS");
    expect(h.site.requests.map((r) => r.url)).toEqual([INSPECTOR_19649]);
  });

  it("names no game when the image has not been seen yet (the inspector page carries none)", async () => {
    const h = await createTestServer();

    const res = await h.callTool("get_screenshot_details", { imageId: 19649 });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent).not.toHaveProperty("gameId");
    expect(res.structuredContent).not.toHaveProperty("gameName");
    expect(res.structuredContent).not.toHaveProperty("permalink");
    expect(h.site.requests.map((r) => r.url)).toEqual([INSPECTOR_19649]);
  });

  it("joins the game and permalink once get_game has shown the image", async () => {
    const h = await createTestServer();
    await h.callTool("get_game", { gameId: 534 });

    const res = await h.callTool("get_screenshot_details", { imageId: 19649 });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent).toMatchObject({
      imageId: 19649,
      gameId: 534,
      gameName: "Hades",
      permalink: `${SITE}/gameData.php?id=534&autoload=19649`,
      harmony: "Near-Tetradic",
    });
    expect(res.text).toContain("Hades");
    expect(res.text).toContain(`${SITE}/gameData.php?id=534&autoload=19649`);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/gameData.php?id=534`, INSPECTOR_19649]);
  });

  it("reports an image ID the site does not have as a clear tool error", async () => {
    const h = await createTestServer();

    // The site answers 200 with a page cut off right after the palette box opens.
    const res = await h.callTool("get_screenshot_details", { imageId: 99999999 });

    expect(res.isError).toBe(true);
    expect(res.text).toContain("no image with ID 99999999");
    expect(res.text).toMatch(/get_game/);
    expect(h.site.requests).toHaveLength(1);
  });

  it("reports a page without the inspector panel as changed markup, not as an unknown image", async () => {
    const h = await createTestServer();
    h.site.alter(INSPECTOR_19649, (body) => body.replace('id="pills-tabContent"', 'id="somethingElse"'));

    const res = await h.callTool("get_screenshot_details", { imageId: 19649 });

    expect(res.isError).toBe(true);
    expect(res.text).toContain(INSPECTOR_19649);
    expect(res.text).toMatch(/changed its markup/);
  });
});
