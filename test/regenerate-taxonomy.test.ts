/**
 * The snapshot regeneration script (ticket #13, `npm run taxonomy:regenerate`). It is a
 * maintainer tool, not an MCP tool, so it is tested through its own entry point with the
 * fake site as transport and a temp copy of the bundled snapshot file.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";
import { regenerateTaxonomy } from "../scripts/regenerate-taxonomy.js";
import { FakeClock } from "./support/fake-clock.js";
import { FakeSite, responses } from "./support/fake-site.js";

const HOME = "https://www.gameuidatabase.com/";
const SNAPSHOT = path.join(import.meta.dirname, "..", "src", "taxonomy", "snapshot.ts");
const MINIMAP = '<a class="animsition-link" href="index.php?&scrn=135">Minimap</a>';
const QUEST_BOARD = '<a class="animsition-link" href="index.php?&scrn=208">Quest Board</a>';

function tempSnapshot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gameui-taxonomy-"));
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "snapshot.ts");
  fs.copyFileSync(SNAPSHOT, file);
  return file;
}

function setup(clock = new FakeClock()) {
  const site = new FakeSite(clock);
  const snapshotFile = tempSnapshot();
  const run = () => regenerateTaxonomy({ transport: site, clock: clock, sleep: clock.sleep, snapshotFile });
  return { site, clock, snapshotFile, run };
}

describe("taxonomy regeneration script", () => {
  it("reproduces the bundled snapshot byte for byte from the recorded homepage, with one request", async () => {
    const { site, snapshotFile, run } = setup();

    const result = await run();

    expect(fs.readFileSync(snapshotFile, "utf8")).toBe(fs.readFileSync(SNAPSHOT, "utf8"));
    expect(result.changed).toBe(false);
    expect(result.report).toContain("No changes");
    // What the homepage cannot confirm is listed, not dropped.
    expect(result.report).toMatch(/Kept from the bundled snapshot.*controls_display/s);
    expect(result.report).toMatch(/screen_type: 901, 68, 166/);
    expect(site.requests.map((r) => r.url)).toEqual([HOME]);
  });

  it("writes and reports a screen type added on the site, with the new capture date", async () => {
    const clock = new FakeClock(Date.UTC(2027, 0, 15, 9, 0, 0));
    const { site, snapshotFile, run } = setup(clock);
    site.alter(HOME, (body) => body.replaceAll(MINIMAP, `${MINIMAP}\n    ${QUEST_BOARD}`));

    const result = await run();
    const written = fs.readFileSync(snapshotFile, "utf8");

    expect(result.changed).toBe(true);
    expect(result.report).toContain("capturedAt: 2026-11-20 -> 2027-01-15");
    expect(result.report).toContain(
      "+ screen_type 208 Quest Board (HUD: Info & Notifications › Goal & Navigation › Quest Board)",
    );
    expect(written).toMatch(/\{id: 135, name: "Minimap"\},\r?\n\s+\{id: 208, name: "Quest Board"\},/);
    expect(written).toContain('capturedAt: "2027-01-15"');
    // The written file is valid TypeScript (query string: the script already imported the old file).
    const { BUNDLED_SNAPSHOT } = await import(/* @vite-ignore */ `${pathToFileURL(snapshotFile).href}?written`);
    expect(BUNDLED_SNAPSHOT.capturedAt).toBe("2027-01-15");
  });

  it("leaves the snapshot alone and fails when the homepage menus cannot be read", async () => {
    const { site, snapshotFile, run } = setup();
    site.always(HOME, responses.html("<html><body><h1>Down for maintenance</h1></body></html>"));

    await expect(run()).rejects.toThrow(/screen-type menu/);
    expect(fs.readFileSync(snapshotFile, "utf8")).toBe(fs.readFileSync(SNAPSHOT, "utf8"));
  });

  it("does not retry a Cloudflare challenge", async () => {
    const { site, run } = setup();
    site.always(HOME, responses.challenge());

    await expect(run()).rejects.toThrow(/blocked this client/);
    expect(site.requests).toHaveLength(1);
  });

  it("makes one request only: a 429 aborts instead of backing off", async () => {
    const { site, snapshotFile, run } = setup();
    site.always(HOME, responses.tooManyRequests());

    await expect(run()).rejects.toThrow(/rate-limiting/);
    expect(site.requests).toHaveLength(1);
    expect(fs.readFileSync(snapshotFile, "utf8")).toBe(fs.readFileSync(SNAPSHOT, "utf8"));
  });
});
