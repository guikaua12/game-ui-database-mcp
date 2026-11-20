/**
 * The taxonomy: every filter dimension and value, indexed for lookup, plus the filter
 * resolver that turns a name or ID into a site filter value.
 *
 * Built from a `TaxonomySnapshot` (bundled, or parsed live by #13), so where the data comes
 * from is the provider's concern (provider.ts). Browse tools use:
 *
 *   taxonomy.resolve("Inventory: Browse", "screen_type")  // -> { id: 71, param: "scrn", ... }
 *   taxonomy.resolve("rpg", "tag")                        // any tag dimension
 *   taxonomy.resolve(103, "ui_style")                     // IDs are accepted directly
 *
 * which throws `AmbiguousFilterError` / `UnknownFilterError` (both tool-facing).
 */
import { AmbiguousFilterError, UnknownFilterError, type FilterCandidate } from "../errors.js";
import type { FilterParam, SnapshotDimension, SnapshotNode, TaxonomySnapshot } from "./types.js";

/** One filter value of one dimension. */
export interface FilterValue {
  dimension: string;
  param: FilterParam;
  id: number;
  name: string;
  /** Menu containers then the name, e.g. ["Stats and Resources", "Resource Management", "Inventory", "Browse"]. */
  path: string[];
  /** Other alternative names (site aliases, labels of other menu placements, shorthands). */
  aliases: string[];
  /** The "All …" value of the dropdown this value sits in, when there is one. */
  parentId?: number;
  hidden?: boolean;
}

export interface DimensionInfo {
  key: string;
  label: string;
  param: FilterParam;
  scope: SnapshotDimension["scope"];
  description: string;
  valueCount: number;
}

/** The result of resolving one name or ID. */
export interface ResolvedFilter {
  /** What the caller passed. */
  input: string;
  dimension: string;
  param: FilterParam;
  id: number;
  name: string;
  path: string[];
  /** How the input matched: an ID, a name, an alternative name, or a near miss. */
  matchedBy: "id" | "name" | "alias" | "fuzzy";
  /** False for an ID the taxonomy does not know (passed through to the site as is). */
  known: boolean;
}

/** Where to resolve: one dimension key, several, or "tag" for every `tag` dimension. */
export type FilterScope = string | readonly string[];

/** Match strength of a lookup key; lower wins, and only ties within the best tier are ambiguous. */
const Tier = { Name: 0, Alias: 1, Shorthand: 2 } as const;
type Tier = (typeof Tier)[keyof typeof Tier];

interface IndexedValue {
  value: FilterValue;
  keys: { key: string; tier: Tier }[];
  /** Normalised full paths of every placement; searched by `search`, not resolved. */
  pathKeys: string[];
}

interface IndexedDimension {
  info: DimensionInfo;
  tree: SnapshotNode[];
  values: IndexedValue[];
}

export class Taxonomy {
  readonly capturedAt: string;
  readonly source: string;
  private readonly dims: IndexedDimension[];

  private constructor(snapshot: TaxonomySnapshot) {
    this.capturedAt = snapshot.capturedAt;
    this.source = snapshot.source;
    this.dims = snapshot.dimensions.map(indexDimension);
  }

  static fromSnapshot(snapshot: TaxonomySnapshot): Taxonomy {
    return new Taxonomy(snapshot);
  }

  dimensions(): DimensionInfo[] {
    return this.dims.map((d) => d.info);
  }

  /** Find a dimension by key or label, tolerant of case, spacing and punctuation. */
  findDimension(name: string): DimensionInfo | undefined {
    const n = normalize(name);
    return this.dims.find((d) => normalize(d.info.key) === n || normalize(d.info.label) === n)?.info;
  }

  values(dimension: string): FilterValue[] {
    return this.dim(dimension).values.map((v) => v.value);
  }

  /** The dimension's menu tree (containers without IDs, values with them). */
  tree(dimension: string): SnapshotNode[] {
    return this.dim(dimension).tree;
  }

  /** Which `tag` dimension a tag ID belongs to. */
  tagDimension(tagId: number): string | undefined {
    return this.inScope("tag").find((v) => v.value.id === tagId)?.value.dimension;
  }

  /**
   * Lenient discovery: values whose name, alias or menu path contains the query (or nearly
   * matches it). Exact matches first, then containment, then near misses.
   */
  search(query: string, scope?: FilterScope): FilterValue[] {
    const n = normalize(query);
    if (!n) return [];
    const scored: { value: FilterValue; rank: number; order: number }[] = [];
    this.inScope(scope).forEach((v, order) => {
      const keys = v.keys.map((k) => k.key);
      let rank: number | undefined;
      if (keys.includes(n)) rank = 0;
      else if ([...keys, ...v.pathKeys].some((k) => k.includes(n))) rank = 1;
      else if (keys.some((k) => damerauLevenshtein(n, k) <= fuzzyBudget(n))) rank = 2;
      if (rank !== undefined) scored.push({ value: v.value, rank, order });
    });
    return scored.sort((a, b) => a.rank - b.rank || a.order - b.order).map((s) => s.value);
  }

  /**
   * Resolve a name or ID to one filter value of the scope. Case, spacing and punctuation
   * are ignored; aliases and near misses are accepted. Throws `AmbiguousFilterError` when
   * several values match equally well and `UnknownFilterError` (with suggestions) when
   * none does. An ID the taxonomy doesn't know is passed through for screen types and tags,
   * where the site has values its menus don't list (and may add new ones).
   */
  resolve(input: string | number, scope: FilterScope): ResolvedFilter {
    const raw = String(input).trim();
    const candidates = this.inScope(scope);
    const what = this.describeScope(scope);

    if (/^\d+$/.test(raw)) return this.resolveId(raw, Number(raw), scope, candidates, what);
    // A line from an error or list_filters, e.g. "… › Inventory › Browse (screen_type 71)".
    const listed = /\(\s*(?:([a-z_]+)\s+)?(\d+)\s*\)\s*$/i.exec(raw);
    if (listed) {
      const dimension = listed[1];
      if (dimension !== undefined && !this.scopeDims(scope).some((d) => d.info.key === dimension)) {
        throw new UnknownFilterError(raw, what, []);
      }
      const inDimension = candidates.filter((v) => dimension === undefined || v.value.dimension === dimension);
      return this.resolveId(raw, Number(listed[2]), scope, inDimension, what);
    }

    const n = normalize(raw);
    if (!n) throw new UnknownFilterError(raw, what, []);

    for (const tier of [Tier.Name, Tier.Alias, Tier.Shorthand]) {
      const hits = candidates.filter((v) => v.keys.some((k) => k.tier === tier && k.key === n));
      if (hits.length === 1) return resolved(raw, hits[0]!.value, tier === Tier.Name ? "name" : "alias");
      if (hits.length > 1) throw new AmbiguousFilterError(raw, what, hits.map((h) => candidate(h.value)));
    }

    let best = Infinity;
    let bestHits: IndexedValue[] = [];
    for (const v of candidates) {
      const d = Math.min(...v.keys.map((k) => damerauLevenshtein(n, k.key)));
      if (d > fuzzyBudget(n) || d > best) continue;
      if (d < best) [best, bestHits] = [d, []];
      bestHits.push(v);
    }
    if (bestHits.length === 1) return resolved(raw, bestHits[0]!.value, "fuzzy");

    throw new UnknownFilterError(raw, what, suggest(n, candidates).map(candidate));
  }

  private resolveId(
    raw: string,
    id: number,
    scope: FilterScope,
    candidates: IndexedValue[],
    what: string,
  ): ResolvedFilter {
    const hits = candidates.filter((v) => v.value.id === id);
    if (hits.length === 1) return resolved(raw, hits[0]!.value, "id");
    if (hits.length > 1) throw new AmbiguousFilterError(raw, what, hits.map((h) => candidate(h.value)));
    const dims = this.scopeDims(scope);
    const params = new Set(dims.map((d) => d.info.param));
    const [param] = params;
    const open = params.size === 1 && (param === "scrn" || param === "tag");
    if (!open || !Number.isSafeInteger(id)) throw new UnknownFilterError(raw, what, []);
    return {
      input: raw,
      dimension: dims.length === 1 ? dims[0]!.info.key : dims[0]!.info.param,
      param: dims[0]!.info.param,
      id,
      name: `ID ${id}`,
      path: [],
      matchedBy: "id",
      known: false,
    };
  }

  private dim(key: string): IndexedDimension {
    const d = this.dims.find((x) => x.info.key === key);
    if (!d) throw new Error(`Unknown taxonomy dimension "${key}"`);
    return d;
  }

  private scopeDims(scope: FilterScope | undefined): IndexedDimension[] {
    if (scope === undefined) return this.dims;
    if (scope === "tag") return this.dims.filter((d) => d.info.param === "tag");
    const keys = typeof scope === "string" ? [scope] : scope;
    return keys.map((k) => this.dim(k));
  }

  private inScope(scope: FilterScope | undefined): IndexedValue[] {
    return this.scopeDims(scope).flatMap((d) => d.values);
  }

  private describeScope(scope: FilterScope | undefined): string {
    if (scope === "tag") return "tag filter";
    const dims = this.scopeDims(scope);
    return dims.length === 1 ? dims[0]!.info.label.toLowerCase() : "filter";
  }
}

function resolved(input: string, v: FilterValue, matchedBy: ResolvedFilter["matchedBy"]): ResolvedFilter {
  return { input, dimension: v.dimension, param: v.param, id: v.id, name: v.name, path: v.path, matchedBy, known: true };
}

function candidate(v: FilterValue): FilterCandidate {
  return { dimension: v.dimension, id: v.id, name: v.name, path: v.path };
}

/** Up to 5 values that contain (or are contained in) the input, or are a near miss. */
function suggest(n: string, candidates: IndexedValue[]): FilterValue[] {
  const scored = candidates
    .map((v, order) => {
      let score = Infinity;
      for (const { key } of v.keys) {
        if (key.includes(n) || (key.length >= 3 && n.includes(key))) score = Math.min(score, 0);
        else score = Math.min(score, damerauLevenshtein(n, key) / Math.max(n.length, key.length));
      }
      return { value: v.value, score, order };
    })
    .filter((s) => s.score <= 0.5);
  return scored
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, 5)
    .map((s) => s.value);
}

function indexDimension(dim: SnapshotDimension): IndexedDimension {
  const byId = new Map<number, IndexedValue>();
  const order: IndexedValue[] = [];

  const walk = (nodes: SnapshotNode[], containers: string[]) => {
    // The "All …" value of a dropdown is the parent of its siblings.
    const allId = containers.length >= 3 ? nodes.find((n) => n.id !== undefined && /^All\b/.test(n.name))?.id : undefined;
    for (const node of nodes) {
      if (node.id === undefined) {
        walk(node.children ?? [], [...containers, node.name]);
        continue;
      }
      const path = [...containers, node.name];
      const qualified = containers.length ? `${containers.at(-1)} ${node.name}` : node.name;
      let entry = byId.get(node.id);
      if (!entry) {
        const value: FilterValue = {
          dimension: dim.key,
          param: dim.param,
          id: node.id,
          name: node.name,
          path,
          aliases: [...(node.aliases ?? []), ...(node.shorthands ?? [])],
        };
        if (allId !== undefined && allId !== node.id) value.parentId = allId;
        if (node.hidden) value.hidden = true;
        entry = { value, keys: [], pathKeys: [] };
        byId.set(node.id, entry);
        order.push(entry);
        addKey(entry, node.name, Tier.Name);
        for (const a of node.aliases ?? []) addKey(entry, a, Tier.Alias);
        for (const s of node.shorthands ?? []) addKey(entry, s, Tier.Shorthand);
        for (const part of node.name.split(/[/&]/)) if (normalize(part).length >= 3 && part !== node.name) addKey(entry, part, Tier.Shorthand);
      } else if (entry.value.name !== node.name) {
        // Listed again elsewhere under another label: that label is an alternative name.
        entry.value.aliases.push(node.name);
        addKey(entry, node.name, Tier.Alias);
      }
      addKey(entry, qualified, Tier.Name);
      addKey(entry, path.join(" "), Tier.Name);
      entry.pathKeys.push(normalize(path.join(" ")));
    }
  };
  walk(dim.values, []);

  return {
    info: {
      key: dim.key,
      label: dim.label,
      param: dim.param,
      scope: dim.scope,
      description: dim.description,
      valueCount: order.length,
    },
    tree: dim.values,
    values: order,
  };
}

function addKey(entry: IndexedValue, text: string, tier: Tier): void {
  const key = normalize(text);
  if (!key) return;
  const existing = entry.keys.find((k) => k.key === key);
  if (existing) existing.tier = Math.min(existing.tier, tier) as Tier;
  else entry.keys.push({ key, tier });
}

/** Lowercase, accents and punctuation removed, "&"/"and" dropped: "Rogue-like" -> "roguelike". */
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/\band\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

/** How many edits a near miss of this (normalised) input may have. */
function fuzzyBudget(n: string): number {
  if (n.length <= 3) return 0;
  if (n.length <= 6) return 1;
  if (n.length <= 12) return 2;
  return 3;
}

/** Optimal-string-alignment distance (Levenshtein plus adjacent transpositions). */
function damerauLevenshtein(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return Math.abs(a.length - b.length);
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  }
  return d[a.length]![b.length]!;
}
