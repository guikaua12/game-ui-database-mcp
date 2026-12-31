import os from "node:os";
import path from "node:path";
import type { Env } from "../context.js";

const APP = "game-ui-database-mcp";
const DEFAULT_MAX_MB = 500;

export interface CacheSettings {
  /** Cache root, or `undefined` when the cache is off. Created lazily on first write. */
  dir: string | undefined;
  maxBytes: number;
}

/**
 * Where the cache lives and how big it may grow:
 *  - `GAMEUI_CACHE=off` (or 0/false/no/disabled) turns it off: nothing is written to disk;
 *  - directory: `createServer({ cacheDir })`, else `GAMEUI_CACHE_DIR`, else the OS cache
 *    dir (`%LOCALAPPDATA%\game-ui-database-mcp\Cache`, `~/Library/Caches/game-ui-database-mcp`,
 *    `$XDG_CACHE_HOME/game-ui-database-mcp` or `~/.cache/game-ui-database-mcp`);
 *  - `GAMEUI_CACHE_MAX_MB` (default 500, fractions allowed) caps its size.
 */
export function resolveCacheSettings(env: Env, explicitDir: string | undefined): CacheSettings {
  const maxBytes = parseMaxMb(env.GAMEUI_CACHE_MAX_MB) * 1024 * 1024;
  if (/^(off|0|false|no|disabled?)$/i.test(env.GAMEUI_CACHE?.trim() ?? "")) return { dir: undefined, maxBytes };
  const dir = explicitDir ?? (env.GAMEUI_CACHE_DIR?.trim() || defaultCacheDir(env));
  return { dir, maxBytes };
}

function parseMaxMb(value: string | undefined): number {
  const mb = Number(value?.trim());
  return value?.trim() && Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_MAX_MB;
}

function defaultCacheDir(env: Env): string {
  switch (process.platform) {
    case "win32":
      return path.join(env.LOCALAPPDATA?.trim() || path.join(os.homedir(), "AppData", "Local"), APP, "Cache");
    case "darwin":
      return path.join(os.homedir(), "Library", "Caches", APP);
    default:
      return path.join(env.XDG_CACHE_HOME?.trim() || path.join(os.homedir(), ".cache"), APP);
  }
}
