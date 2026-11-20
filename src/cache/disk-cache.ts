import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Clock } from "../site/scheduler.js";
import { VERSION } from "../version.js";

/**
 * Persistent disk cache: one entry per request under `<cacheDir>/entries/`, named by a
 * hash of the request. JSON entries (`<hash>.json`) hold the PARSED result plus
 * `fetchedAt`; images are raw bytes (`<hash>.bin`) with a JSON sidecar (`<hash>.json`).
 *
 * Every operation is synchronous and best effort: an unreadable, corrupt or
 * half-written file is a miss, and a failed write never fails a tool call. Sync I/O
 * keeps entries consistent between concurrent tool calls of one process; writes go
 * through a temp file + rename so other processes never read a partial entry.
 *
 * Freshness comes from `fetchedAt` (injected clock). Expired entries stay on disk for
 * the stale fallback until the size cap removes them. Last access, which orders that
 * removal (least recently used first), is the `.json` file's mtime, set from the
 * injected clock on every write and hit.
 */

const DAY = 24 * 60 * 60 * 1000;

/** How long each type of data stays fresh. */
export const CACHE_TTL_MS = {
  /** Homepage filter menus (#13). */
  taxonomy: 7 * DAY,
  /** A game's main page (`gameData.php`). */
  game: 7 * DAY,
  /** A game's HUD / video tab fragments (#9). */
  gameTab: 7 * DAY,
  search: DAY,
  /** browse_screens / browse_games pages and the colour-info lookup (#6, #7). */
  listing: DAY,
  /** `galleryscript/inspector.php` (#10). */
  inspector: DAY,
  /** `/uploads/` images (cached by `SiteFetcher.getBinary` itself). */
  image: 30 * DAY,
} as const;

export type CacheType = keyof typeof CACHE_TTL_MS;

/**
 * Bump when the shape of cached parsed results changes without a package version
 * bump. The package version is part of every JSON key as well, so a release never
 * reads results parsed by older code. Image bytes do not depend on code and survive
 * upgrades.
 */
const FORMAT = 1;

export interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
  /** `fetchedAt` is at least the type's TTL ago. */
  expired: boolean;
}

export interface BinaryValue {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

interface EntryFile {
  format: number;
  type: CacheType;
  key: string;
  fetchedAt: number;
}

interface JsonEntryFile<T> extends EntryFile {
  value: T;
}

interface BinarySidecar extends EntryFile {
  status: number;
  headers: Record<string, string>;
  size: number;
}

export interface DiskCacheOptions {
  dir: string;
  clock: Clock;
  /** Size cap for all entries together (the image registry is not counted). */
  maxBytes: number;
}

export class DiskCache {
  private readonly entriesDir: string;
  /** Bytes on disk, known after the first scan (lazy: nothing is read at startup). */
  private totalBytes: number | undefined;
  /** Last access time handed out; access times are unique and increasing. */
  private lastAccess = 0;

  constructor(private readonly options: DiskCacheOptions) {
    this.entriesDir = path.join(options.dir, "entries");
  }

  get<T>(type: CacheType, key: string): CacheEntry<T> | undefined {
    const file = this.entryPath(type, key, ".json");
    const entry = readJson<JsonEntryFile<T>>(file);
    if (!this.isEntry(entry, type, key) || !("value" in entry)) return undefined;
    this.touch(file);
    return { value: entry.value, fetchedAt: entry.fetchedAt, expired: this.isExpired(type, entry.fetchedAt) };
  }

  put<T>(type: CacheType, key: string, value: T): void {
    const entry: JsonEntryFile<T> = { format: FORMAT, type, key, fetchedAt: this.options.clock.now(), value };
    const file = this.entryPath(type, key, ".json");
    const before = sizeOf(file);
    if (!this.write(file, Buffer.from(JSON.stringify(entry), "utf8"))) return;
    this.stored(file, sizeOf(file) - before);
  }

  getBinary(type: CacheType, key: string): CacheEntry<BinaryValue> | undefined {
    const sidecarFile = this.entryPath(type, key, ".json");
    const sidecar = readJson<BinarySidecar>(sidecarFile);
    if (!this.isEntry(sidecar, type, key)) return undefined;
    let body: Buffer;
    try {
      body = fs.readFileSync(this.entryPath(type, key, ".bin"));
    } catch {
      return undefined;
    }
    if (body.length !== sidecar.size) return undefined;
    this.touch(sidecarFile);
    return {
      value: { status: sidecar.status, headers: { ...sidecar.headers }, body },
      fetchedAt: sidecar.fetchedAt,
      expired: this.isExpired(type, sidecar.fetchedAt),
    };
  }

  putBinary(type: CacheType, key: string, value: BinaryValue): void {
    const sidecar: BinarySidecar = {
      format: FORMAT,
      type,
      key,
      fetchedAt: this.options.clock.now(),
      status: value.status,
      headers: value.headers,
      size: value.body.length,
    };
    const binFile = this.entryPath(type, key, ".bin");
    const sidecarFile = this.entryPath(type, key, ".json");
    const before = sizeOf(binFile) + sizeOf(sidecarFile);
    // Bytes first: a sidecar only ever describes a complete body.
    const written =
      this.write(binFile, value.body) && this.write(sidecarFile, Buffer.from(JSON.stringify(sidecar), "utf8"));
    if (!written) return;
    this.stored(sidecarFile, sizeOf(binFile) + sizeOf(sidecarFile) - before);
  }

  private isEntry(entry: EntryFile | undefined, type: CacheType, key: string): entry is EntryFile {
    return (
      entry !== undefined &&
      entry !== null &&
      entry.format === FORMAT &&
      entry.type === type &&
      entry.key === key &&
      typeof entry.fetchedAt === "number"
    );
  }

  private isExpired(type: CacheType, fetchedAt: number): boolean {
    return this.options.clock.now() - fetchedAt >= CACHE_TTL_MS[type];
  }

  private entryPath(type: CacheType, key: string, ext: ".json" | ".bin"): string {
    // Parsed results depend on the code that parsed them; image bytes do not.
    const version = type === "image" ? "" : VERSION;
    const hash = createHash("sha256").update(JSON.stringify([FORMAT, version, type, key])).digest("hex");
    return path.join(this.entriesDir, `${hash.slice(0, 40)}${ext}`);
  }

  /** After an entry was written: mark it just used and enforce the size cap. */
  private stored(jsonFile: string, addedBytes: number): void {
    // The first measurement already includes the entry just written.
    this.totalBytes = this.totalBytes === undefined ? this.measure() : this.totalBytes + addedBytes;
    this.touch(jsonFile);
    if (this.totalBytes > this.options.maxBytes) this.enforceCap();
  }

  /** Bytes on disk right now (first write of this process; also seeds `lastAccess`). */
  private measure(): number {
    return this.scan().reduce((sum, e) => sum + e.bytes, 0);
  }

  private write(file: string, data: Buffer): boolean {
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(tmp, data);
      fs.renameSync(tmp, file);
      return true;
    } catch {
      // Best effort: the cache must never fail a tool call.
      fs.rmSync(tmp, { force: true });
      return false;
    }
  }

  /** Record an access: the entry's mtime becomes a unique, increasing clock time. */
  private touch(file: string): void {
    // Access times continue after those already on disk (an earlier process's).
    if (this.totalBytes === undefined) this.totalBytes = this.measure();
    this.lastAccess = Math.max(this.options.clock.now(), this.lastAccess + 1);
    try {
      const at = new Date(this.lastAccess);
      fs.utimesSync(file, at, at);
    } catch {
      // best effort
    }
  }

  /** Remove least recently used entries until everything fits under `maxBytes`. */
  private enforceCap(): void {
    const entries = this.scan();
    let total = entries.reduce((sum, e) => sum + e.bytes, 0);
    if (total > this.options.maxBytes) {
      entries.sort((a, b) => a.accessedAt - b.accessedAt);
      for (const entry of entries) {
        if (total <= this.options.maxBytes) break;
        for (const file of entry.files) fs.rmSync(file, { force: true });
        total -= entry.bytes;
      }
    }
    this.totalBytes = total;
  }

  /** Every entry on disk: its files, total size and last access (mtime of its `.json`). */
  private scan(): { files: string[]; bytes: number; accessedAt: number }[] {
    const byHash = new Map<string, { files: string[]; bytes: number; accessedAt: number }>();
    let names: string[];
    try {
      names = fs.readdirSync(this.entriesDir);
    } catch {
      return [];
    }
    for (const name of names) {
      const match = /^([0-9a-f]{40})\.(json|bin)$/.exec(name);
      if (!match) continue; // temp files of in-flight writes
      const file = path.join(this.entriesDir, name);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(file);
      } catch {
        continue;
      }
      const entry = byHash.get(match[1]!) ?? { files: [], bytes: 0, accessedAt: 0 };
      entry.files.push(file);
      entry.bytes += stat.size;
      // A `.bin` without its sidecar (interrupted write) counts as least recently used.
      if (match[2] === "json") entry.accessedAt = stat.mtimeMs;
      byHash.set(match[1]!, entry);
      this.lastAccess = Math.max(this.lastAccess, Math.ceil(stat.mtimeMs));
    }
    return [...byHash.values()];
  }
}

function sizeOf(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}
