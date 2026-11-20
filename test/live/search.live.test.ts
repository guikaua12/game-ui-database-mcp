import { describe, expect, it } from "vitest";
import { createLiveTestServer } from "../support/live.js";

// Structure-only assertions: the live site's content changes over time.
describe("search (live)", () => {
  it("finds Hades with a year, its series and a text-match count", async () => {
    const h = await createLiveTestServer();

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError, res.text).toBe(false);
    const hades = res.structuredContent.games.find((g: { id: number }) => g.id === 534);
    expect(hades).toMatchObject({ name: "Hades", year: 2018, url: "https://www.gameuidatabase.com/gameData.php?id=534" });
    expect(res.structuredContent.series).toContainEqual(expect.objectContaining({ id: 167 }));
    expect(res.structuredContent.textMatchCount).toBeGreaterThan(0);
  });

  it("returns colour suggestions for a hex query", async () => {
    const h = await createLiveTestServer();

    const res = await h.callTool("search", { query: "#ff0000" });

    expect(res.isError, res.text).toBe(false);
    expect(res.structuredContent.colours.length).toBeGreaterThan(0);
    expect(res.structuredContent.colours[0]).toMatchObject({ hexFilter: expect.stringMatching(/^[0-9a-f-]+$/i) });
  });
});
