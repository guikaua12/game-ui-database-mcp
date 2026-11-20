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
});
