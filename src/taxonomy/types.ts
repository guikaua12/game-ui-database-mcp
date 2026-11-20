/**
 * Shape of a taxonomy snapshot: the bundled one (snapshot.ts) and, later, one parsed from
 * the live homepage (#13). Plain data, no behaviour; `Taxonomy` (taxonomy.ts) indexes it.
 */

/** The site URL parameter a dimension maps to. */
export type FilterParam = "scrn" | "tag" | "plat" | "hex" | "sort";

/**
 * A menu entry. A node with an `id` is a filter value; a node without one is a container
 * (a menu group, section or dropdown) whose name becomes part of its children's path.
 */
export interface SnapshotNode {
  id?: number;
  name: string;
  /** Other names the site uses for this value (image-tag labels, other menu labels). */
  aliases?: string[];
  /** Curated, non-canonical shorthands; they lose to names and aliases of other values. */
  shorthands?: string[];
  /** Present on the site but hidden in its menus. */
  hidden?: boolean;
  children?: SnapshotNode[];
}

export interface SnapshotDimension {
  /** Stable key, e.g. "genre", "screen_type". */
  key: string;
  label: string;
  param: FilterParam;
  /** What the dimension describes: the game, a screen, a video, or the listing itself. */
  scope: "game" | "screen" | "video" | "listing";
  description: string;
  values: SnapshotNode[];
}

export interface TaxonomySnapshot {
  /** Date (YYYY-MM-DD) the data was read from the site. */
  capturedAt: string;
  source: string;
  dimensions: SnapshotDimension[];
}
