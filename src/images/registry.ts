/**
 * Image registry: image ID -> everything needed to show or cite that screen.
 *
 * Image URLs cannot be built from an image ID (filenames carry upload timestamps and
 * random suffixes), so every screen the server sees — on a game page (get_game), in a
 * listing (browse_screens) or a game tab — is recorded here, and tools that take image
 * IDs (view_screenshots, get_screenshot_details) look them up here.
 *
 * Records are plain JSON so a persistent implementation (disk cache, #12) can store
 * them as-is: implement `ImageRegistry` (or seed an `InMemoryImageRegistry` from disk
 * with `record(saved)` and persist `entries()`).
 */

export interface ScreenTypeRef {
  id: number;
  name: string;
}

export interface ImageRecord {
  imageId: number;
  gameId: number;
  /** Unknown when the sighting did not name the game. */
  gameName?: string;
  /** Thumbnail JPEG (`_thumb.jpg`); for videos, the poster frame. */
  thumbUrl: string;
  /** Full-size JPEG. Videos have no full-size still: this is their poster too. Never an MP4. */
  imageUrl: string;
  width?: number;
  height?: number;
  isVideo: boolean;
  /** MP4 URL, videos only. */
  videoUrl?: string;
  /**
   * Screen types. `undefined` = not known from the sightings so far (listings do not
   * carry them); `[]` = known to have none.
   */
  screenTypes?: ScreenTypeRef[];
}

export interface ImageRegistry {
  /**
   * Upsert. A later, sparser sighting never erases what is already known: fields that
   * are `undefined` in the new record keep their previous value.
   */
  record(images: Iterable<ImageRecord>): void;
  get(imageId: number): ImageRecord | undefined;
  /** Every known record (e.g. to persist them). */
  entries(): ImageRecord[];
}

export class InMemoryImageRegistry implements ImageRegistry {
  private readonly byId = new Map<number, ImageRecord>();

  record(images: Iterable<ImageRecord>): void {
    for (const image of images) {
      const known = this.byId.get(image.imageId);
      this.byId.set(image.imageId, known ? mergeRecords(known, image) : copy(image));
    }
  }

  get(imageId: number): ImageRecord | undefined {
    const found = this.byId.get(imageId);
    return found && copy(found);
  }

  entries(): ImageRecord[] {
    return [...this.byId.values()].map(copy);
  }
}

function mergeRecords(known: ImageRecord, update: ImageRecord): ImageRecord {
  const merged: ImageRecord = { ...known };
  for (const [key, value] of Object.entries(update) as [keyof ImageRecord, unknown][]) {
    if (value !== undefined) (merged as unknown as Record<string, unknown>)[key] = value;
  }
  return copy(merged);
}

function copy(record: ImageRecord): ImageRecord {
  return { ...record, ...(record.screenTypes ? { screenTypes: record.screenTypes.map((s) => ({ ...s })) } : {}) };
}
