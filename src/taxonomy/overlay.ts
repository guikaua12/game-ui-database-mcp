/**
 * Overlay a homepage parse on a base snapshot (normally the bundled one). The base stays
 * the source of truth for everything the homepage does not show (controls/display tags,
 * sort orders, colour shades, screen types missing from the menus, curated aliases,
 * ordering), so the overlay only ever ADDS:
 *
 *  - a value whose ID the base dimension lacks, at its homepage menu path (containers are
 *    matched case- and punctuation-insensitively and created when missing), right after
 *    the value the homepage lists before it;
 *  - a homepage label of a known ID that is none of its known names, as an alias.
 *
 * A tag ID listed in a second tag menu stays in the dimension that has it (tag IDs are
 * shared by all `tag` dimensions, and one ID in two of them would be ambiguous).
 *
 * Nothing is removed or renamed: a value missing from the homepage may simply be one the
 * menus never listed. Overlaying the homepage the base was built from changes nothing.
 */
import { ParseError } from "../errors.js";
import { HOMEPAGE_DIMENSIONS, HOMEPAGE_URL, type HomepageMenus } from "../site/homepage.js";
import { normalize } from "./taxonomy.js";
import type { SnapshotDimension, SnapshotNode, TaxonomySnapshot } from "./types.js";

/**
 * A homepage parse is plausible when every menu dimension is there with at least this
 * share of the values the bundled snapshot has for it (anything less is a markup change,
 * a maintenance page or a partial response, and must not replace the menus for 7 days).
 */
const MIN_SHARE_OF_BUNDLED = 0.6;

/**
 * Throw `ParseError` unless every homepage dimension is present with a plausible number
 * of values compared with `bundled`.
 */
export function assertPlausible(menus: HomepageMenus, bundled: TaxonomySnapshot, url = HOMEPAGE_URL): void {
  const problems: string[] = [];
  for (const key of HOMEPAGE_DIMENSIONS) {
    const base = bundled.dimensions.find((d) => d.key === key);
    if (!base) continue;
    const found = menus.dimensions.find((d) => d.key === key);
    const count = found ? leafIds(found.values).size : 0;
    const expected = leafIds(base.values).size;
    if (count < Math.ceil(expected * MIN_SHARE_OF_BUNDLED)) problems.push(`${key}: ${count} of ~${expected} values`);
  }
  if (problems.length) throw new ParseError(url, `implausible filter menus (${problems.join("; ")})`);
}

export function leafIds(nodes: SnapshotNode[], into = new Set<number>()): Set<number> {
  for (const n of nodes) {
    if (n.id !== undefined) into.add(n.id);
    if (n.children) leafIds(n.children, into);
  }
  return into;
}

/** One change an overlay made, for the regeneration script's report. */
export interface OverlayChange {
  dimension: string;
  kind: "added" | "alias";
  id: number;
  name: string;
  path: string[];
}

export interface OverlayResult {
  snapshot: TaxonomySnapshot;
  changes: OverlayChange[];
}

export function overlayHomepageMenus(base: TaxonomySnapshot, menus: HomepageMenus): OverlayResult {
  const changes: OverlayChange[] = [];
  // Tag IDs are shared by every `tag` dimension: one listed under another tag menu is not new.
  const tagIds = new Set<number>();
  for (const dim of base.dimensions) if (dim.param === "tag") walkLeaves(dim.values, (n) => tagIds.add(n.id!));
  const dimensions = base.dimensions.map((dim) => {
    const live = menus.dimensions.find((d) => d.key === dim.key);
    return live ? overlayDimension(dim, live.values, changes, dim.param === "tag" ? tagIds : new Set()) : dim;
  });
  return {
    snapshot: { ...base, capturedAt: new Date(menus.fetchedAt).toISOString().slice(0, 10), dimensions },
    changes,
  };
}

/** `knownElsewhere`: IDs other dimensions of the same parameter already own (updated with additions). */
function overlayDimension(
  base: SnapshotDimension,
  live: SnapshotNode[],
  changes: OverlayChange[],
  knownElsewhere: Set<number>,
): SnapshotDimension {
  const values = structuredClone(base.values);
  const known = new Map<number, SnapshotNode[]>();
  walkLeaves(values, (node) => known.set(node.id!, [...(known.get(node.id!) ?? []), node]));

  const visit = (liveNodes: SnapshotNode[], target: SnapshotNode[], path: string[]) => {
    let previousId: number | undefined;
    for (const node of liveNodes) {
      if (node.id === undefined) {
        const container = findOrCreateContainer(target, node.name);
        visit(node.children ?? [], container.children!, [...path, container.name]);
        continue;
      }
      const placements = known.get(node.id);
      if (placements) {
        const names = placements.flatMap((p) => [p.name, ...(p.aliases ?? []), ...(p.shorthands ?? [])]).map(normalize);
        if (!names.includes(normalize(node.name))) {
          (placements[0]!.aliases ??= []).push(node.name);
          changes.push({ dimension: base.key, kind: "alias", id: node.id, name: node.name, path: [...path, node.name] });
        }
      } else if (knownElsewhere.has(node.id)) {
        // Listed in this menu too, but it belongs to another dimension: leave it there.
      } else {
        const added: SnapshotNode = { id: node.id, name: node.name, ...(node.hidden ? { hidden: true } : {}) };
        const after = previousId === undefined ? -1 : target.findIndex((n) => n.id === previousId);
        target.splice(after >= 0 ? after + 1 : target.length, 0, added);
        known.set(node.id, [added]);
        knownElsewhere.add(node.id);
        changes.push({ dimension: base.key, kind: "added", id: node.id, name: node.name, path: [...path, node.name] });
      }
      previousId = node.id;
    }
  };
  visit(live, values, []);
  return { ...base, values };
}

function findOrCreateContainer(nodes: SnapshotNode[], name: string): SnapshotNode {
  const existing = nodes.find((n) => n.id === undefined && normalize(n.name) === normalize(name));
  if (existing) return existing;
  const created: SnapshotNode = { name: displayName(name), children: [] };
  nodes.push(created);
  return created;
}

/** Section headings are upper case on the site ("HUD MESSAGES"); new ones get title case. */
function displayName(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, sep: string, c: string) => sep + c.toUpperCase());
}

function walkLeaves(nodes: SnapshotNode[], fn: (node: SnapshotNode) => void): void {
  for (const n of nodes) {
    if (n.id !== undefined) fn(n);
    if (n.children) walkLeaves(n.children, fn);
  }
}
