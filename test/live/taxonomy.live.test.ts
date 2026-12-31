import { expect, it } from "vitest";
import { regenerateTaxonomy } from "../../scripts/regenerate-taxonomy.js";
import { createLiveTransport } from "../support/live-guard.js";

// One homepage request. A dry run: reports what a regeneration would change, writes nothing.
// Structure only: real site changes show up in the report (logged), not as failures.
it("parses the live homepage menus plausibly and overlays them on the bundled snapshot (dry run)", async () => {
  const transport = createLiveTransport();

  const result = await regenerateTaxonomy({ transport, dryRun: true });

  console.log(result.report);
  expect(result.report).toMatch(/^capturedAt: \d{4}-\d{2}-\d{2} -> \d{4}-\d{2}-\d{2}$/m);
  expect(result.report).toContain("Dry run: nothing written.");
  expect(transport.requestLog).toEqual(["https://www.gameuidatabase.com/"]);
});
