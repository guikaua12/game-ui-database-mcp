import { describe, expect, it } from "vitest";
import { createTestServer } from "./support/harness.js";

const SITE = "https://www.gameuidatabase.com";

describe("search", () => {
  it("finds Hades games with years, the Hades series and the screenshot text-match count", async () => {
    const h = await createTestServer();

    const res = await h.callTool("search", { query: "Hades" });

    expect(res.isError).toBe(false);
    expect(res.structuredContent.games).toEqual([
      {
        id: 534,
        name: "Hades",
        year: 2018,
        logoUrl: `${SITE}/uploads/logo/Hades_Logo_01242021-122446.jpg`,
        youtubeUrl: "https://www.youtube.com/watch?v=CuxhFFCJzIU",
        url: `${SITE}/gameData.php?id=534`,
      },
      {
        id: 2192,
        name: "Hades II",
        year: 2025,
        logoUrl: `${SITE}/uploads/logo/HadesII_Logo_10022025-043533.jpg`,
        url: `${SITE}/gameData.php?id=2192`,
      },
    ]);
    expect(res.structuredContent.series).toEqual([{ id: 167, name: "Hades", url: `${SITE}/?set=0&series=167` }]);
    expect(res.structuredContent.textMatchCount).toBe(29);
    expect(res.text).toContain("Hades (2018)");
    expect(res.text).toContain("Hades II (2025)");
    expect(res.text).toContain(`${SITE}/gameData.php?id=534`);
    expect(h.site.requests.map((r) => r.url)).toEqual([`${SITE}/search.php?t=Hades`]);
  });
});
