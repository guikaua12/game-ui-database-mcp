import fs from "node:fs";
import path from "node:path";
import { InMemoryImageRegistry, type ImageRecord, type ImageRegistry } from "./registry.js";

/**
 * The image registry kept on disk (`<cacheDir>/image-registry.jsonl`), so image IDs
 * seen in an earlier session (or by another server sharing the cache folder) still
 * resolve. It is not a cache entry: no expiry, never removed by the size cap.
 *
 * The file is an append-only log of records (one JSON object per line), replayed with
 * the registry's normal merge rules (a later, sparser sighting never erases fields).
 * `record` appends only records that actually changed, so repeat calls (cache hits)
 * do not grow it. A `get` miss re-reads lines other processes appended meanwhile. The
 * log is compacted on load when it holds far more lines than records (a record another
 * process appends during that rewrite can be lost; it comes back on its next sighting).
 *
 * All I/O is synchronous and best effort: if the file can't be read or written the
 * registry still works in memory for this session.
 */
export class PersistentImageRegistry implements ImageRegistry {
  private readonly memory = new InMemoryImageRegistry();
  /** Bytes of the log already replayed into `memory` (`undefined` = not loaded yet). */
  private readOffset: number | undefined;

  constructor(private readonly file: string) {}

  static inCacheDir(cacheDir: string): PersistentImageRegistry {
    return new PersistentImageRegistry(path.join(cacheDir, "image-registry.jsonl"));
  }

  record(images: Iterable<ImageRecord>): void {
    this.load();
    const changed: ImageRecord[] = [];
    for (const image of images) {
      const before = this.memory.get(image.imageId);
      this.memory.record([image]);
      const after = this.memory.get(image.imageId)!;
      if (!before || JSON.stringify(before) !== JSON.stringify(after)) changed.push(after);
    }
    if (changed.length === 0) return;
    // Our own lines are replayed again on the next catch-up; merging is idempotent.
    this.append(changed.map((r) => JSON.stringify(r)).join("\n") + "\n");
  }

  get(imageId: number): ImageRecord | undefined {
    this.load();
    const known = this.memory.get(imageId);
    if (known) return known;
    this.catchUp();
    return this.memory.get(imageId);
  }

  entries(): ImageRecord[] {
    this.load();
    this.catchUp();
    return this.memory.entries();
  }

  private load(): void {
    if (this.readOffset !== undefined) return;
    this.readOffset = 0;
    const lines = this.catchUp();
    const records = this.memory.entries();
    if (lines > 1000 && lines > 2 * records.length) this.compact(records);
  }

  /** Replay complete lines appended since the last read; returns how many were read. */
  private catchUp(): number {
    let data: Buffer;
    try {
      const fd = fs.openSync(this.file, "r");
      try {
        const size = fs.fstatSync(fd).size;
        if (size < this.readOffset!) this.readOffset = 0; // replaced by a compaction
        data = Buffer.alloc(size - this.readOffset!);
        fs.readSync(fd, data, 0, data.length, this.readOffset!);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return 0;
    }
    const end = data.lastIndexOf(0x0a) + 1; // a partly written last line waits
    this.readOffset! += end;
    let count = 0;
    for (const line of data.subarray(0, end).toString("utf8").split("\n")) {
      const record = parseRecord(line);
      if (record) this.memory.record([record]);
      count++;
    }
    return count;
  }

  private append(text: string): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, text);
    } catch {
      // best effort: the record stays in memory
    }
  }

  private compact(records: ImageRecord[]): void {
    const tmp = `${this.file}.${process.pid}.tmp`;
    try {
      const text = records.map((r) => JSON.stringify(r)).join("\n") + "\n";
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, this.file);
      this.readOffset = Buffer.byteLength(text);
    } catch {
      fs.rmSync(tmp, { force: true });
    }
  }
}

function parseRecord(line: string): ImageRecord | undefined {
  if (!line.trim()) return undefined;
  try {
    const r = JSON.parse(line) as ImageRecord;
    const valid =
      Number.isInteger(r?.imageId) &&
      Number.isInteger(r.gameId) &&
      typeof r.thumbUrl === "string" &&
      typeof r.imageUrl === "string" &&
      typeof r.isVideo === "boolean";
    return valid ? r : undefined;
  } catch {
    return undefined;
  }
}
