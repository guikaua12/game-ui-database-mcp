/**
 * Fixture recorder: saves REAL gameuidatabase.com responses for the fake site.
 *
 * Usage:
 *   npm run fixtures:record -- <url> [<url> ...]      record missing fixtures only
 *   npm run fixtures:record -- --force <url> ...      re-record these URLs
 *   npm run fixtures:record -- --all                  re-record every existing recorded fixture
 *   npm run fixtures:record -- --dry-run <url> ...    show what would be fetched
 *
 * URLs may be absolute or site-relative ("/search.php?t=Hades"). Use the exact URL your
 * code will request (canonical form: `/?set=…` never `/index.php?…`, `set` first, tags
 * sorted ascending); the fake site matches on path + sorted non-empty query params.
 *
 * Politeness (hard rules, see docs/research and the spec):
 *   - requests go through the production `node:https` transport with the honest UA;
 *   - at least 1.5 s (default 3 s) between live requests, enforced machine-wide via a lock file in
 *     the OS temp dir (test/support/live-guard.ts), so parallel agents queue up;
 *   - existing fixtures are skipped unless --force/--all;
 *   - a 429 or a Cloudflare challenge aborts the whole run immediately (nothing saved).
 *
 * Output: test/fixtures/site/<slug>.<ext> + <slug>.<ext>.meta.json (url, status, headers).
 */
import { createLiveTransport } from "./live-guard.js";
import {
  KEPT_HEADERS,
  RECORDED_DIR,
  SITE_ORIGIN,
  fixtureKey,
  fixtureSlug,
  recordedFixtures,
  writeFixture,
} from "./fixtures.js";
import { DEFAULT_USER_AGENT } from "../../src/version.js";

const args = process.argv.slice(2);
const force = args.includes("--force") || args.includes("--all");
const dryRun = args.includes("--dry-run");
const existing = recordedFixtures();

let urls = args.filter((a) => !a.startsWith("--")).map((u) => new URL(u, SITE_ORIGIN).toString());
if (args.includes("--all")) {
  urls = [...existing.values()].map((fx) => fx.meta.url).filter((u): u is string => !!u);
}
if (urls.length === 0) {
  console.error("Usage: npm run fixtures:record -- [--force|--all|--dry-run] <url> [<url> ...]");
  process.exit(2);
}

for (const url of urls) {
  if (!url.startsWith(`${SITE_ORIGIN}/`)) {
    console.error(`Refusing non-gameuidatabase.com URL: ${url}`);
    process.exit(2);
  }
}

const transport = createLiveTransport();
let saved = 0;

for (const url of urls) {
  const prior = existing.get(fixtureKey(url));
  if (prior && !force) {
    console.log(`skip    ${url}  (exists: ${prior.name})`);
    continue;
  }
  if (dryRun) {
    console.log(`would   ${url}`);
    continue;
  }
  const res = await transport.getBinary(url);
  const contentType = res.headers["content-type"] ?? "";
  if (res.status === 429) {
    console.error(`ABORT   ${url} -> 429 (retry-after: ${res.headers["retry-after"] ?? "-"}). Wait a minute; do not loop.`);
    process.exitCode = 1;
    break;
  }
  if (res.headers["cf-mitigated"] === "challenge" || (res.status === 403 && /just a moment/i.test(res.body.toString("utf8")))) {
    console.error(`ABORT   ${url} -> Cloudflare challenge (${res.status}). Not saved; do not retry.`);
    process.exitCode = 1;
    break;
  }
  const headers: Record<string, string> = {};
  for (const h of KEPT_HEADERS) if (res.headers[h] !== undefined) headers[h] = res.headers[h];
  const name = prior?.meta.bodyFile.replace(/\.[a-z0-9]+$/i, "") ?? fixtureSlug(url);
  const file = writeFixture(
    RECORDED_DIR,
    name,
    { url, status: res.status, headers, recordedAt: new Date().toISOString(), userAgent: DEFAULT_USER_AGENT },
    res.body,
  );
  saved++;
  const flag = res.status === 200 ? "saved  " : "SAVED! ";
  console.log(`${flag} ${url} -> ${res.status} ${contentType} ${res.body.length} B  (${file})`);
}

console.log(`\n${transport.requestLog.length} live request(s), ${saved} fixture(s) written to ${RECORDED_DIR}`);
