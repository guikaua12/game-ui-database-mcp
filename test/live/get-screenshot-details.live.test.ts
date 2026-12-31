import { describe, expect, it } from "vitest";
import { createLiveTestServer } from "../support/live.js";

// Structure-only assertions: the live site's content changes over time.
describe("get_screenshot_details (live)", () => {
  it("returns the Hades title screen's palette, screen types and OCR text", async () => {
    const h = await createLiveTestServer();

    const res = await h.callTool("get_screenshot_details", { imageId: 19649 });

    expect(res.isError, res.text).toBe(false);
    const details = res.structuredContent;
    expect(details.imageId).toBe(19649);
    expect(details.palette.length).toBeGreaterThan(0);
    expect(details.palette[0]).toMatchObject({
      hex: expect.stringMatching(/^[0-9a-f]{6}$/),
      hueId: expect.any(Number),
      shadeId: expect.any(Number),
      percent: expect.any(Number),
      accent: expect.any(Boolean),
    });
    expect(details.screenTypes.length).toBeGreaterThan(0);
    expect(details.screenTypes[0]).toMatchObject({ id: expect.any(Number), name: expect.any(String) });
    expect(details.text).toMatch(/HADES/);
  });

  it("reports a nonexistent image ID as a tool error", async () => {
    const h = await createLiveTestServer();

    const res = await h.callTool("get_screenshot_details", { imageId: 99999999 });

    expect(res.isError).toBe(true);
    expect(res.text).toContain("no image with ID 99999999");
  });
});
