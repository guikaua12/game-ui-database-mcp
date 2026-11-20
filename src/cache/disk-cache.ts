import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Clock } from "../site/scheduler.js";
import { VERSION } from "../version.js";

/**
 * Persistent disk cache: one file per entry under `<cacheDir>/entries/`, named by a
 * hash of the request. JSON entries hold the PARSED result plus `fetchedAt`; images
 * are stored as raw bytes (`.bin`) with a JSON sidecar.
 *
 * Every operation is synchronous and best effort: an unreadable, corrupt or
 * half-written file is a miss, and a failed write never fails a tool call. Sync I/O
 * keeps entries consistent between concurrent tool calls of one process; writes go
 * through a temp file + rename so other processes never read a partial entry.
 *
 * Freshness comes from `fetchedAt` (injected clock). Last access, used by the LRU size
 * cap, is the entry file's mtime, set from the injected clock on every write and hit.
 */

const DAY = 24 * 60 * 60 * 1000;

/** How long each kind of data stays fresh. Expired entries are kept for the stale fallback. */
export const CACHE_TTL_MS = {
  /** Homepage filter menus (#13). */
  taxonomy: 7 * DAY,
  /** A game's main page (`gameData.php`). */
  game: 7 * DAY,
  /** A game's HUD / video tab fragments (#9). */
  gameTab: 7 * DAY,
  search: DAY,
  /** browse_screens / browse_games pages, incl. the colour-info lookup (#6, #7). */
  listing: DAY,
  /** `galleryscript/inspector.php` (#10). */
  inspector: DAY,
  /** `/uploads/` images (cached automatically by `SiteFetcher.getBinary`). */
  image: 30 * DAY,
} as const;

export type CacheType = keyof typeof CACHE_TTL_MS;

/**
 * Bump when the shape of cached parsed results changes without a package version
 * bump. The package version is part of every JSON key too, so a release never reads
 * entries parsed by older code. Images are raw bytes and survive upgrades.
 */
const FORMAT = 1;

export interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
  /** `fetchedAt` is older than the type's TTL. */
  expired: boolean;
}

export interface BinaryEntry {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

interface JsonFile<T> {
  format: number;
  type: CacheType;
  key: string;
  fetchedAt: number;
  value: T;
}

export interface DiskCacheOptions {
  dir: string;
  clock: Clock;
  maxBytes: number;
}

export class DiskCache {
  private readonly entriesDir: string;

  constructor(private readonly options: DiskCacheOptions) {
    this.entriesDir = path.join(options.dir, "entries");
  }

  get<T>(type: CacheType, key: string): CacheEntry<T> | undefined {
    const file = this.jsonPath(type, key);
    const entry = readJson<JsonFile<T>>(file);
    if (!entry || entry.format !== FORMAT || entry.type !== type || entry.key !== key) return undefined;
    if (typeof entry.fetchedAt !== "number" || !("value" in entry)) return undefined;
    return { value: entry.value, fetchedAt: entry.fetchedAt, expired: this.isExpired(type, entry.fetchedAt) };
  }

  put<T>(type: CacheType, key: string, value: T): void {
    const entry: JsonFile<T> = { format: FORMAT, type, key, fetchedAt: this.options.clock.now(), value };
    this.write(this.jsonPath(type, key), Buffer.from(JSON.stringify(entry), "utf8"));
  }

  private isExpired(type: CacheType, fetchedAt: number): boolean {
    return this.options.clock.now() - fetchedAt >= CACHE_TTL_MS[type];
  }

  private jsonPath(type: CacheType, key: string): string {
    const hash = createHash("sha256").update(JSON.stringify([FORMAT, VERSION, type, key])).digest("hex");
    return path.join(this.entriesDir, `${hash.slice(0, 40)}.json`);
  }

  private write(file: string, data: Buffer): void {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
      fs.writeFileSync(tmp, data);
      try {
        fs.renameSync(tmp, file);
      } catch {
        fs.rmSync(tmp, { force: true });
      }
    } catch {
      // Best effort: the cache must never fail a tool call.
    }
  }
}

function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}
