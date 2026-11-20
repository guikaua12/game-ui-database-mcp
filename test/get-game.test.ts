import { describe, expect, it } from "vitest";
import { createTestServer } from "./support/harness.js";

const SITE = "https://www.gameuidatabase.com";

describe("get_game", () => {
  it("returns Hades' context: year, platform, series, contributor, tags by dimension, related titles, footage", async () => {
    const h = await createTestServer();

    const res = await h.callTool("get_game", { gameId: 534 });

    expect(res.isError, res.text).toBe(false);
    const game = res.structuredContent;
    expect(game).toMatchObject({
      id: 534,
      name: "Hades",
      year: 2018,
      platform: { id: 1, name: "Console & PC" },
      series: { id: 167, name: "Hades" },
      contributor: { name: "Travis Luckenbaugh", url: "https://www.x.com/TL_84" },
      youtubeUrl: "https://www.youtube.com/watch?v=CuxhFFCJzIU",
      headerImageUrl: `${SITE}/uploads/Hades01242021-120222-29319.jpg`,
      url: `${SITE}/gameData.php?id=534`,
    });
    expect(game.tags).toEqual({
      controls_display: [
        { id: 80, name: "Gamepad" },
        { id: 86, name: "Switch / WiiU" },
        { id: 92, name: "Widescreen" },
      ],
      genre: [
        { id: 15, name: "Action" },
        { id: 13, name: "Roguelike" },
      ],
      game_aesthetic: [{ id: 20, name: "2D Art" }],
      camera: [{ id: 43, name: "Top-Down" }],
      theme: [
        { id: 54, name: "Ancient Greece" },
        { id: 72, name: "Underworld" },
      ],
      ui_style: [
        { id: 106, name: "Hand Drawn/Painted" },
        { id: 102, name: "Skeuomorphic" },
      ],
    });
    expect(game.related).toHaveLength(15);
    expect(game.related[0]).toEqual({
      id: 1549,
      name: "Cult of the Lamb",
      logoUrl: `${SITE}/uploads/logo/CultoftheLamb_Logo_10182022-105553.jpg`,
      url: `${SITE}/gameData.php?id=1549`,
    });
    expect(game.related).toContainEqual(expect.objectContaining({ id: 2192, name: "Hades II" }));
    // The page's JSON-LD block is a hard-coded template for another game.
    expect(JSON.stringify(game)).not.toContain("Piece by Piece");
    expect(res.text).not.toContain("Piece by Piece");
    expect(res.text).toContain("Hades (2018)");
    expect(res.text).toContain(`${SITE}/gameData.php?id=534`);
    // Overview only: the HUD and video tabs are separate fetches (not part of this call).
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/gameData.php?id=534`]);
  });
});
