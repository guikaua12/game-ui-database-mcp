/**
 * Fixture storage. One fixture = one body file + one `<body file>.meta.json` sidecar
 * holding the URL, status and relevant headers. There is no central manifest:
 * the fake site indexes fixtures by scanning the directories below.
 *
 *   test/fixtures/site/       real responses, recorded ONLY by record-fixtures.ts
 *   test/fixtures/synthetic/  hand-made responses (challenge page, broken markup)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SITE_ORIGIN = "https://www.gameuidatabase.com";
export const FIXTURES_ROOT = fileURLToPath(new URL("../fixtures/", import.meta.url));
export const RECORDED_DIR = path.join(FIXTURES_ROOT, "site");
export const SYNTHETIC_DIR = path.join(FIXTURES_ROOT, "synthetic");

/** Response headers worth keeping with a fixture. */
export const KEPT_HEADERS = [
  "content-type",
  "cache-control",
  "cf-mitigated",
  "cf-cache-status",
  "retry-after",
  "location",
  "last-modified",
  "etag",
];

export interface FixtureMeta {
  /** Absolute URL as requested. `null` for synthetic responses not bound to a URL. */
  url: string | null;
  status: number;
  headers: Record<string, string>;
  /** Body file name, relative to the meta file's directory. */
  bodyFile: string;
  recordedAt?: string;
  userAgent?: string;
  synthetic?: boolean;
  note?: string;
}

export interface Fixture {
  name: string;
  meta: FixtureMeta;
  body: Buffer;
}

/**
 * Key used to match a request to a fixture: path with repeated slashes collapsed,
 * query parameters sorted, empty parameters dropped. Tests that care about the exact
 * URL a tool sent assert on `site.requests` (verbatim), not on this key.
 */
export function fixtureKey(url: string): string {
  const u = new URL(url, SITE_ORIGIN);
  const params = [...u.searchParams.entries()]
    .filter(([k, v]) => k !== "" && v !== "")
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  const query = params.map(([k, v]) => `${k}=${v}`).join("&");
  const pathname = u.pathname.replace(/\/{2,}/g, "/");
  return `${u.host}${pathname}${query ? `?${query}` : ""}`;
}

/** File-system friendly name derived from a URL (informational; matching uses meta.url). */
export function fixtureSlug(url: string): string {
  const u = new URL(url, SITE_ORIGIN);
  const p = u.pathname.replace(/^\/+/, "").replace(/\/+/g, "__") || "root";
  const q = u.search.replace(/^\?&?/, "");
  const raw = q ? `${p}--${q}` : p;
  return raw.replace(/&/g, "_").replace(/[^A-Za-z0-9._=,-]/g, "-").slice(0, 150);
}

export function extensionFor(contentType: string | undefined): string {
  const ct = (contentType ?? "").toLowerCase();
  if (ct.includes("html")) return ".html";
  if (ct.includes("json")) return ".json";
  if (ct.includes("jpeg") || ct.includes("jpg")) return ".jpg";
  if (ct.includes("png")) return ".png";
  if (ct.includes("mp4")) return ".mp4";
  if (ct.startsWith("text/")) return ".txt";
  return ".bin";
}

function readDir(dir: string): Fixture[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".meta.json"))
    .map((metaFile) => {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, metaFile), "utf8")) as FixtureMeta;
      return {
        name: metaFile.replace(/\.meta\.json$/, ""),
        meta,
        body: fs.readFileSync(path.join(dir, meta.bodyFile)),
      };
    });
}

let recordedIndex: Map<string, Fixture> | undefined;

/** Recorded fixtures indexed by `fixtureKey(url)`. Loaded once per test worker. */
export function recordedFixtures(): Map<string, Fixture> {
  if (!recordedIndex) {
    recordedIndex = new Map();
    for (const fx of readDir(RECORDED_DIR)) {
      if (fx.meta.url) recordedIndex.set(fixtureKey(fx.meta.url), fx);
    }
  }
  return recordedIndex;
}

/** A synthetic fixture by name, e.g. `cloudflare-challenge`. */
export function syntheticFixture(name: string): Fixture {
  const fx = readDir(SYNTHETIC_DIR).find((f) => f.name === name || f.name.replace(/\.[^.]+$/, "") === name);
  if (!fx) throw new Error(`No synthetic fixture named "${name}" in ${SYNTHETIC_DIR}`);
  return fx;
}

export function writeFixture(dir: string, slug: string, meta: Omit<FixtureMeta, "bodyFile">, body: Buffer): string {
  fs.mkdirSync(dir, { recursive: true });
  const ext = extensionFor(meta.headers["content-type"]);
  const bodyFile = slug.toLowerCase().endsWith(ext) ? slug : `${slug}${ext}`;
  fs.writeFileSync(path.join(dir, bodyFile), body);
  const full: FixtureMeta = { ...meta, bodyFile };
  fs.writeFileSync(path.join(dir, `${bodyFile}.meta.json`), `${JSON.stringify(full, null, 2)}\n`);
  return bodyFile;
}
