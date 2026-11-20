import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { ToolFacingError } from "../errors.js";
import type { DimensionInfo, FilterScope, FilterValue, ResolvedFilter, Taxonomy } from "../taxonomy/taxonomy.js";
import type { SnapshotNode } from "../taxonomy/types.js";
import { toolResult, withToolErrors } from "./result.js";

interface TreeNode {
  id?: number;
  name: string;
  aliases?: string[];
  hidden?: boolean;
  children?: TreeNode[];
}

const treeNode: z.ZodType<TreeNode> = z.lazy(() =>
  z.object({
    id: z.number().int().optional(),
    name: z.string(),
    aliases: z.array(z.string()).optional(),
    hidden: z.boolean().optional(),
    children: z.array(treeNode).optional(),
  }),
);

const filterValue = z.object({
  id: z.number().int(),
  name: z.string(),
  path: z.string().describe("Menu path, e.g. 'Stats and Resources › Resource Management › Inventory › Browse'."),
  parentId: z.number().int().optional().describe("The 'All …' value this one belongs to."),
  aliases: z.array(z.string()).optional(),
  hidden: z.boolean().optional(),
});

const resolvedFilter = z.object({
  input: z.string(),
  dimension: z.string(),
  param: z.string(),
  id: z.number().int(),
  name: z.string(),
  path: z.string(),
  matchedBy: z.enum(["id", "name", "alias", "fuzzy"]),
  known: z.boolean().describe("False for an ID not in the taxonomy; it is still passed to the site."),
});

const nameOrId = z.union([z.string().trim().min(1), z.number().int().nonnegative()]);

/** Each resolvable browse filter and the taxonomy scope it resolves in. */
const RESOLVE_SCOPES = {
  screenType: "screen_type",
  platform: "platform",
  sort: "sort",
  hue: "colour_hue",
  shade: "colour_shade",
} as const satisfies Record<string, FilterScope>;

const outputSchema = {
  taxonomy: z.object({ capturedAt: z.string(), source: z.string() }),
  dimensions: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        param: z.string().describe("Site URL parameter: scrn, tag, plat, hex or sort."),
        scope: z.string(),
        description: z.string(),
        valueCount: z.number().int(),
        values: z.array(filterValue).optional(),
        tree: z.array(treeNode).optional(),
      }),
    )
    .optional(),
  matches: z.array(filterValue.extend({ dimension: z.string(), param: z.string() })).optional(),
  resolved: z
    .object({
      screenType: resolvedFilter.optional(),
      tags: z.array(resolvedFilter).optional(),
      platform: resolvedFilter.optional(),
      sort: resolvedFilter.optional(),
      hue: resolvedFilter.optional(),
      shade: resolvedFilter.optional(),
    })
    .optional(),
};

export function registerListFiltersTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    "list_filters",
    {
      title: "List Game UI Database filters",
      description:
        "The gameuidatabase.com taxonomy: filter dimensions (screen type, genre, theme, platform, UI style, " +
        "colours, sort, ...) with their values, site IDs and the URL parameter each maps to. No arguments: " +
        "every dimension with its value count. `dimension`: all values of one dimension (screen types as " +
        "their menu tree). `query`: values whose name, alternative name or menu path matches. `resolve`: " +
        "check how names or IDs resolve for the browse tools (errors list candidates or suggestions).",
      inputSchema: {
        dimension: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe(
            "Dimension key or label: screen_type, platform, genre, game_aesthetic, camera, theme, age_rating, " +
              "controls_display, ui_style, ui_elements, shape_pattern, material_texture, video_transition, " +
              "video_animation, colour_hue, colour_shade, sort.",
          ),
        query: z.string().trim().min(1).optional().describe("Find values by name, e.g. 'inventory' or 'pixel'."),
        resolve: z
          .object({
            screenType: nameOrId.optional(),
            tags: z.array(nameOrId).optional().describe("Any tag dimension (genre, theme, UI style, ...)."),
            platform: nameOrId.optional(),
            sort: nameOrId.optional(),
            hue: nameOrId.optional(),
            shade: nameOrId.optional(),
          })
          .optional()
          .describe("Names or IDs to resolve exactly as the browse tools will."),
      },
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    withToolErrors(async ({ dimension, query, resolve }) => {
      const taxonomy = await ctx.taxonomy.get();
      const dim = dimension === undefined ? undefined : findDimension(taxonomy, dimension);
      const out: Record<string, unknown> = { taxonomy: { capturedAt: taxonomy.capturedAt, source: taxonomy.source } };
      const text: string[] = [];

      if (resolve) {
        const resolved: Record<string, ResolvedFilter | ResolvedFilter[]> = {};
        for (const [field, scope] of Object.entries(RESOLVE_SCOPES)) {
          const input = resolve[field as keyof typeof RESOLVE_SCOPES];
          if (input !== undefined) resolved[field] = taxonomy.resolve(input, scope);
        }
        if (resolve.tags) resolved.tags = resolve.tags.map((t) => taxonomy.resolve(t, "tag"));
        out.resolved = mapValues(resolved, (r) => (Array.isArray(r) ? r.map(resolvedOut) : resolvedOut(r)));
        text.push(formatResolved(resolved));
      }
      if (query !== undefined) {
        const matches = taxonomy.search(query, dim?.key);
        out.matches = matches.map((v) => ({ dimension: v.dimension, param: v.param, ...valueOut(v) }));
        text.push(formatMatches(query, dim, matches));
      }
      if (!resolve && query === undefined) {
        if (dim) {
          const isTree = dim.key === "screen_type";
          out.dimensions = [
            isTree
              ? { ...dim, tree: taxonomy.tree(dim.key).map(treeOut) }
              : { ...dim, values: taxonomy.values(dim.key).map(valueOut) },
          ];
          text.push(isTree ? formatTree(dim, taxonomy.tree(dim.key)) : formatValues(dim, taxonomy.values(dim.key)));
        } else {
          out.dimensions = taxonomy.dimensions();
          text.push(formatOverview(taxonomy));
        }
      }
      return toolResult(text.join("\n\n"), out);
    }),
  );
}

function findDimension(taxonomy: Taxonomy, name: string): DimensionInfo {
  const dim = taxonomy.findDimension(name);
  if (!dim) {
    throw new ToolFacingError(
      `Unknown dimension "${name}". Dimensions: ${taxonomy
        .dimensions()
        .map((d) => d.key)
        .join(", ")}.`,
    );
  }
  return dim;
}

function mapValues<T, U>(obj: Record<string, T>, fn: (v: T) => U): Record<string, U> {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v)]));
}

const pathText = (path: string[]) => path.join(" › ");

function valueOut(v: FilterValue) {
  return {
    id: v.id,
    name: v.name,
    path: pathText(v.path),
    ...(v.parentId !== undefined ? { parentId: v.parentId } : {}),
    ...(v.aliases.length ? { aliases: v.aliases } : {}),
    ...(v.hidden ? { hidden: true } : {}),
  };
}

function treeOut(node: SnapshotNode): TreeNode {
  const aliases = [...(node.aliases ?? []), ...(node.shorthands ?? [])];
  return {
    ...(node.id !== undefined ? { id: node.id } : {}),
    name: node.name,
    ...(aliases.length ? { aliases } : {}),
    ...(node.hidden ? { hidden: true } : {}),
    ...(node.children ? { children: node.children.map(treeOut) } : {}),
  };
}

function resolvedOut(r: ResolvedFilter) {
  return { ...r, path: pathText(r.path) };
}

function formatOverview(taxonomy: Taxonomy): string {
  return [
    `Game UI Database filter dimensions (taxonomy captured ${taxonomy.capturedAt}):`,
    ...taxonomy.dimensions().map((d) => `- ${d.key} (${d.param}, ${d.valueCount} values): ${d.description}`),
    "Call list_filters with `dimension` for its values, or `query` to find a value by name.",
  ].join("\n");
}

function aliasText(aliases: string[] | undefined): string {
  return aliases?.length ? ` (also: ${aliases.join(", ")})` : "";
}

function formatValues(dim: DimensionInfo, values: FilterValue[]): string {
  return [
    `${dim.label} [${dim.key}, URL parameter ${dim.param}], ${values.length} values:`,
    ...values.map((v) => `- ${pathText(v.path)} [${v.id}]${aliasText(v.aliases)}`),
  ].join("\n");
}

function formatTree(dim: DimensionInfo, tree: SnapshotNode[]): string {
  const lines = [`${dim.label} [${dim.key}, URL parameter ${dim.param}], ${dim.valueCount} values:`];
  const walk = (nodes: SnapshotNode[], depth: number) => {
    for (const n of nodes) {
      const pad = "  ".repeat(depth);
      if (n.id === undefined) {
        lines.push(`${pad}${n.name}:`);
        walk(n.children ?? [], depth + 1);
      } else {
        lines.push(`${pad}- ${n.name} [${n.id}]${aliasText([...(n.aliases ?? []), ...(n.shorthands ?? [])])}`);
      }
    }
  };
  walk(tree, 0);
  return lines.join("\n");
}

function formatMatches(query: string, dim: DimensionInfo | undefined, matches: FilterValue[]): string {
  const where = dim ? ` in ${dim.key}` : "";
  if (!matches.length) return `No filter value${where} matches "${query}". Call list_filters without a query to see every dimension.`;
  return [
    `${matches.length} filter values${where} match "${query}":`,
    ...matches.map((v) => `- ${pathText(v.path)} [${v.dimension} ${v.id}, ${v.param}]${aliasText(v.aliases)}`),
  ].join("\n");
}

function formatResolved(resolved: Record<string, ResolvedFilter | ResolvedFilter[]>): string {
  const lines = ["Resolved filters:"];
  for (const [field, value] of Object.entries(resolved)) {
    for (const r of Array.isArray(value) ? value : [value]) {
      const target = r.known ? `${pathText(r.path)} [${r.dimension} ${r.id}, ${r.param}=${r.id}]` : `${r.param}=${r.id} (ID not in the taxonomy, passed through)`;
      lines.push(`- ${field} "${r.input}" → ${target}${r.matchedBy === "fuzzy" ? " (closest match)" : ""}`);
    }
  }
  return lines.join("\n");
}
