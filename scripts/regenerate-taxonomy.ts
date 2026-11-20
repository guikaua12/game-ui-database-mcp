/**
 * Regenerate the bundled taxonomy snapshot (src/taxonomy/snapshot.ts) from the live site.
 *
 * Usage:
 *   npm run taxonomy:regenerate                  fetch the homepage once, rewrite snapshot.ts, report
 *   npm run taxonomy:regenerate -- --dry-run     report only, write nothing
 *   npm run taxonomy:regenerate -- --from <file> use a saved homepage instead of the site
 *                                                (e.g. test/fixtures/site/root.html: no request)
 *
 * It makes ONE homepage request, through the production `node:https` transport with the
 * honest User-Agent, behind the machine-wide live-request guard (test/support/live-guard.ts)
 * and the server's own `SiteFetcher` (Cloudflare challenge detection), with no retries: a 429,
 * 503, challenge or failed/implausible parse aborts without touching the file. After a 429,
 * wait a few minutes before trying again.
 *
 * The homepage menus are overlaid on the current snapshot exactly as the server's live
 * refresh does (src/taxonomy/overlay.ts): new values are added at their menu path, new labels
 * of known values become aliases, nothing is removed. So values the homepage never shows
 * (controls/display tags, sort orders, colour shades, `scrn=901`, screen types missing from
 * the menus) and the curated aliases survive; the report lists them. `capturedAt` becomes
 * the fetch date. Everything above `export const BUNDLED_SNAPSHOT` (the header comment) is
 * kept as is; the rest is rewritten in the file's existing format, so a run that finds no
 * change leaves the file byte for byte identical apart from `capturedAt`. Review the diff,
 * then run `npm test` (tests that count taxonomy values may need the new counts).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SiteFetcher, type Clock, type Sleep } from "../src/site/fetcher.js";
import type { SiteTransport } from "../src/site/transport.js";
import { HOMEPAGE_DIMENSIONS, assertPlausible, leafIds, parseHomepageMenus, type HomepageMenus } from "../src/taxonomy/homepage.js";
import { overlayHomepageMenus } from "../src/taxonomy/overlay.js";
import { loadHomepageMenus } from "../src/taxonomy/provider.js";
import type { SnapshotNode, TaxonomySnapshot } from "../src/taxonomy/types.js";

export const DEFAULT_SNAPSHOT_FILE = fileURLToPath(new URL("../src/taxonomy/snapshot.ts", import.meta.url));
const EXPORT_LINE = "export const BUNDLED_SNAPSHOT: TaxonomySnapshot = {";

export interface RegenerateOptions {
  /** Where the homepage comes from: a transport (live or fake) or a saved page. */
  transport?: SiteTransport;
  html?: string;
  clock?: Clock;
  sleep?: Sleep;
  snapshotFile?: string;
  /** Report only. */
  dryRun?: boolean;
}

export interface RegenerateResult {
  changed: boolean;
  report: string;
}

export async function regenerateTaxonomy(options: RegenerateOptions): Promise<RegenerateResult> {
  const clock = options.clock ?? { now: () => Date.now() };
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const file = options.snapshotFile ?? DEFAULT_SNAPSHOT_FILE;
  const source = fs.readFileSync(file, "utf8");
  const exportAt = source.indexOf(EXPORT_LINE);
  if (exportAt < 0) throw new Error(`${file} has no "${EXPORT_LINE}" line`);
  const base = ((await import(pathToFileURL(file).href)) as { BUNDLED_SNAPSHOT: TaxonomySnapshot }).BUNDLED_SNAPSHOT;

  let menus: HomepageMenus;
  if (options.html !== undefined) {
    menus = parseHomepageMenus(options.html, clock.now());
    assertPlausible(menus, base);
  } else {
    if (!options.transport) throw new Error("regenerateTaxonomy needs a transport or html");
    // No cache (a regeneration always reads the site) and no 429/503 retries: one request only.
    const fetcher = new SiteFetcher({ transport: options.transport, clock, sleep, cache: null, politeness: { maxRetries: 0 } });
    menus = await loadHomepageMenus(fetcher, clock, base);
  }

  const { snapshot, changes } = overlayHomepageMenus(base, menus);
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const output = source.slice(0, exportAt) + serializeSnapshot(snapshot).replace(/\n/g, eol);
  const changed = changes.length > 0;
  if (!options.dryRun && output !== source) fs.writeFileSync(file, output);

  const lines = [`Taxonomy snapshot ${path.relative(process.cwd(), file) || file}`];
  lines.push(`capturedAt: ${base.capturedAt} -> ${snapshot.capturedAt}`);
  if (!changed) lines.push("No changes: every value on the homepage is already in the snapshot.");
  for (const c of changes) {
    const what = c.kind === "added" ? "+" : "~ new label for";
    lines.push(`${what} ${c.dimension} ${c.id} ${c.name} (${c.path.join(" › ")})`);
  }
  lines.push("Kept from the bundled snapshot (not on the homepage, review if the site removed them):");
  for (const dim of base.dimensions) {
    const live = menus.dimensions.find((d) => d.key === dim.key);
    if (!live || !HOMEPAGE_DIMENSIONS.includes(dim.key)) {
      lines.push(`  ${dim.key}: all ${leafIds(dim.values).size} values (the homepage has no menu for it)`);
      continue;
    }
    const onSite = leafIds(live.values);
    const missing = [...leafIds(dim.values)].filter((id) => !onSite.has(id));
    if (missing.length) lines.push(`  ${dim.key}: ${missing.join(", ")}`);
  }
  if (options.dryRun) lines.push("Dry run: nothing written.");
  else lines.push(output === source ? "File unchanged." : "File written; review the diff and run npm test.");
  return { changed, report: lines.join("\n") };
}

/** The snapshot as TypeScript, in the hand-written format of snapshot.ts. */
export function serializeSnapshot(snapshot: TaxonomySnapshot): string {
  const q = (s: string) => JSON.stringify(s);
  const out = [EXPORT_LINE, `  capturedAt: ${q(snapshot.capturedAt)},`, `  source: ${q(snapshot.source)},`, "  dimensions: ["];
  for (const dim of snapshot.dimensions) {
    out.push(
      "    {",
      `      key: ${q(dim.key)},`,
      `      label: ${q(dim.label)},`,
      `      param: ${q(dim.param)},`,
      `      scope: ${q(dim.scope)},`,
      `      description: ${q(dim.description)},`,
      "      values: [",
    );
    serializeNodes(dim.values, 8, out);
    out.push("      ],", "    },");
  }
  out.push("  ],", "};", "");
  return out.join("\n");
}

function serializeNodes(nodes: SnapshotNode[], indent: number, out: string[]): void {
  const pad = " ".repeat(indent);
  const list = (items: string[]) => `[${items.map((s) => JSON.stringify(s)).join(", ")}]`;
  for (const node of nodes) {
    const fields = [
      ...(node.id !== undefined ? [`id: ${node.id}`] : []),
      `name: ${JSON.stringify(node.name)}`,
      ...(node.aliases?.length ? [`aliases: ${list(node.aliases)}`] : []),
      ...(node.shorthands?.length ? [`shorthands: ${list(node.shorthands)}`] : []),
      ...(node.hidden ? ["hidden: true"] : []),
    ];
    if (!node.children) {
      out.push(`${pad}{${fields.join(", ")}},`);
      continue;
    }
    out.push(`${pad}{`, ...fields.map((f) => `${pad}  ${f},`), `${pad}  children: [`);
    serializeNodes(node.children, indent + 4, out);
    out.push(`${pad}  ],`, `${pad}},`);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const fromAt = args.indexOf("--from");
  const from = fromAt >= 0 ? args[fromAt + 1] : undefined;
  if (fromAt >= 0 && !from) throw new Error("--from needs a file");
  let result: RegenerateResult;
  if (from) {
    result = await regenerateTaxonomy({ html: fs.readFileSync(from, "utf8"), dryRun });
  } else {
    const { createLiveTransport } = await import("../test/support/live-guard.js");
    result = await regenerateTaxonomy({ transport: createLiveTransport(), dryRun });
  }
  console.log(result.report);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
