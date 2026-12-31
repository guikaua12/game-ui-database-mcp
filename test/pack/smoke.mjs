/**
 * Offline smoke run of an INSTALLED package (plain JS, so it runs on any Node the package
 * claims to support). test/pack/pack.test.ts copies it into the temp project that installed
 * the tarball and runs: node smoke.mjs <fixtures dir> <cache dir>
 *
 * It calls every tool once with the README's examples, through the installed package's
 * createServer and an in-memory MCP client. The site is a fake transport serving the recorded
 * fixtures: a URL without a fixture fails the run, so nothing reaches gameuidatabase.com.
 * Exits non-zero if any call fails.
 */
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "game-ui-database-mcp/dist/server.js";

const [fixturesDir, cacheDir] = process.argv.slice(2);

/** Same matching key as test/support/fixtures.ts: collapsed slashes, sorted non-empty params. */
function key(url) {
  const u = new URL(url, "https://www.gameuidatabase.com");
  const params = [...u.searchParams.entries()]
    .filter(([k, v]) => k !== "" && v !== "")
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  const query = params.map(([k, v]) => `${k}=${v}`).join("&");
  return `${u.host}${u.pathname.replace(/\/{2,}/g, "/")}${query ? `?${query}` : ""}`;
}

const fixtures = new Map();
for (const file of fs.readdirSync(fixturesDir).filter((f) => f.endsWith(".meta.json"))) {
  const meta = JSON.parse(fs.readFileSync(path.join(fixturesDir, file), "utf8"));
  fixtures.set(key(meta.url), { meta, file: path.join(fixturesDir, meta.bodyFile) });
}

const requested = [];
function respond(url) {
  requested.push(url);
  const fixture = fixtures.get(key(url));
  if (!fixture) throw new Error(`smoke: no fixture for ${url}`);
  return { status: fixture.meta.status, headers: fixture.meta.headers, body: fs.readFileSync(fixture.file) };
}
const transport = {
  async getText(url) {
    const res = respond(url);
    return { ...res, body: res.body.toString("utf8") };
  },
  async getBinary(url) {
    return respond(url);
  },
};

// Fake time: the scheduler's 3 s page spacing advances the clock instead of waiting.
let now = Date.now();
const server = createServer({
  transport,
  clock: { now: () => now },
  sleep: async (ms) => {
    now += ms;
  },
  cacheDir,
  env: {},
});

const client = new Client({ name: "pack-smoke", version: "0.0.0" });
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await Promise.all([server.connect(serverSide), client.connect(clientSide)]);

const calls = [
  ["search", { query: "Hades" }],
  ["list_filters", { query: "inventory" }],
  ["browse_screens", { screenType: "Inventory: Browse", tags: ["RPG", "Action"], limit: 10 }],
  ["browse_screens", { colour: { hex: "#840401" } }],
  ["browse_games", { series: "Hades", sort: "Release Date (Newest)" }],
  ["get_game", { gameId: 534 }],
  ["get_screenshot_details", { imageId: 19649 }],
  ["view_screenshots", { images: [19649] }],
];

let failed = 0;
for (const [name, args] of calls) {
  try {
    const res = await client.callTool({ name, arguments: args });
    const kinds = res.content.map((c) => c.type);
    const ok = !res.isError && res.structuredContent !== undefined;
    if (!ok) failed++;
    const first = res.content[0]?.type === "text" ? res.content[0].text.split("\n")[0] : "";
    console.log(`${ok ? "ok  " : "FAIL"} ${name} ${JSON.stringify(args)} -> [${kinds.join(",")}] ${first}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${name} ${JSON.stringify(args)} -> ${err && err.message}`);
  }
}
await client.close();
console.log(`node ${process.version}: ${calls.length - failed}/${calls.length} calls ok, ${requested.length} fixture requests`);
process.exit(failed ? 1 : 0);
