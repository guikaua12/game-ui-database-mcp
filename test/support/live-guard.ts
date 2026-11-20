/**
 * Machine-wide politeness guard for anything that hits the LIVE site from this repo
 * (the fixture recorder and `npm run test:live`).
 *
 * Every live request:
 *   1. takes a lock file in the OS temp dir (shared by every worktree / agent on this
 *      machine, so two processes never hit the site at the same time),
 *   2. waits until at least `minGapMs` (default 3 s, never below 1.5 s) after the previous live
 *      request from ANY process finished (timestamp kept next to the lock),
 *   3. performs the request through the production `node:https` transport,
 *   4. records the finish time and releases the lock.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHttpsTransport, type SiteTransport } from "../../src/site/transport.js";
import { DEFAULT_USER_AGENT } from "../../src/version.js";

const GUARD_DIR = path.join(os.tmpdir(), "game-ui-database-mcp-live");
const LOCK_FILE = path.join(GUARD_DIR, "request.lock");
const LAST_FILE = path.join(GUARD_DIR, "last-request-at");
const STALE_LOCK_MS = 90_000;
const MAX_WAIT_MS = 10 * 60_000;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function acquireLock(): Promise<void> {
  fs.mkdirSync(GUARD_DIR, { recursive: true });
  const started = Date.now();
  let warned = false;
  for (;;) {
    try {
      fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: "wx" });
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    try {
      if (Date.now() - fs.statSync(LOCK_FILE).mtimeMs > STALE_LOCK_MS) {
        fs.rmSync(LOCK_FILE, { force: true });
        continue;
      }
    } catch {
      continue; // lock vanished between calls
    }
    if (Date.now() - started > MAX_WAIT_MS) {
      throw new Error(`Live-request lock ${LOCK_FILE} held for over ${MAX_WAIT_MS / 1000}s; giving up.`);
    }
    if (!warned) {
      console.error(`[live-guard] another process is talking to the live site; waiting for ${LOCK_FILE}`);
      warned = true;
    }
    await delay(250);
  }
}

function releaseLock(): void {
  fs.rmSync(LOCK_FILE, { force: true });
}

function lastRequestAt(): number {
  try {
    return Number(fs.readFileSync(LAST_FILE, "utf8")) || 0;
  } catch {
    return 0;
  }
}

export interface LiveTransport extends SiteTransport {
  /** Live requests made by this transport instance. */
  readonly requestLog: string[];
}

export function createLiveTransport(options: { minGapMs?: number; userAgent?: string } = {}): LiveTransport {
  // 3 s, not the 1.5 s floor: during the first recording run the site answered 429
  // (no Retry-After) to the 7th request at 1.5 s spacing, right after two ~550 KB pages.
  const minGapMs = Math.max(1500, options.minGapMs ?? 3000);
  const inner = createHttpsTransport({ userAgent: options.userAgent ?? DEFAULT_USER_AGENT });
  const requestLog: string[] = [];

  async function guarded<T>(url: string, run: () => Promise<T>): Promise<T> {
    await acquireLock();
    try {
      const wait = lastRequestAt() + minGapMs - Date.now();
      if (wait > 0) await delay(wait);
      requestLog.push(url);
      try {
        return await run();
      } finally {
        fs.writeFileSync(LAST_FILE, String(Date.now()));
      }
    } finally {
      releaseLock();
    }
  }

  return {
    requestLog,
    getText: (url, opts) => guarded(url, () => inner.getText(url, opts)),
    getBinary: (url, opts) => guarded(url, () => inner.getBinary(url, opts)),
  };
}
