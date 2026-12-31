import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { searchSite, type SearchResult } from "../site/search.js";
import { cachedToolResult, freshnessOutput, withToolErrors } from "./result.js";

const namedLink = { id: z.number().int(), name: z.string(), url: z.string() };

const outputSchema = {
  query: z.string().describe("The query as sent to the site (hex colours without '#')."),
  games: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      year: z.number().int().nullable(),
      logoUrl: z.string().optional(),
      youtubeUrl: z.string().optional(),
      url: z.string(),
    }),
  ),
  series: z.array(z.object(namedLink)),
  screenTypes: z.array(z.object(namedLink)),
  filters: z.array(z.object({ dimension: z.string(), ...namedLink })),
  colours: z.array(
    z.object({ kind: z.enum(["hex", "group"]), hexFilter: z.string(), label: z.string(), url: z.string() }),
  ),
  textMatchCount: z.number().int(),
  searchUrl: z.string(),
  ...freshnessOutput,
};

export function registerSearchTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    "search",
    {
      title: "Search Game UI Database",
      description:
        "Live search on gameuidatabase.com (unofficial). Matches game names (with release year), series, " +
        "screen types (e.g. 'inventory'), filter values (e.g. 'pixel') and hex colours (e.g. 'ff0000' or " +
        "'#3fa9f5'), and counts screenshots whose on-screen text contains the query. Use the returned IDs " +
        "with the other tools.",
      inputSchema: {
        query: z.string().trim().min(1).describe("Game name, series, category, filter name or hex colour."),
        refresh: z.boolean().optional().describe("Skip cached data and ask the site again."),
      },
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    withToolErrors(async ({ query, refresh }) => {
      const fetcher = ctx.fetcher.forCall({ refresh });
      const result = await searchSite(fetcher, await ctx.taxonomy.get(), query);
      return cachedToolResult(formatSearch(result), { ...result }, fetcher);
    }),
  );
}

function formatSearch(r: SearchResult): string {
  const lines = [`gameuidatabase.com search for "${r.query}":`];
  const section = <T>(title: string, items: T[], fmt: (item: T) => string) => {
    if (items.length) lines.push(`${title} (${items.length}):`, ...items.map((i) => `- ${fmt(i)}`));
  };
  section("Games", r.games, (g) => `${g.name}${g.year ? ` (${g.year})` : ""} [gameId ${g.id}] ${g.url}`);
  section("Series", r.series, (s) => `${s.name} [series ${s.id}] ${s.url}`);
  section("Screen types", r.screenTypes, (s) => `${s.name} [screenType ${s.id}] ${s.url}`);
  section("Filters", r.filters, (f) => `${f.name} [${f.dimension} tag ${f.id}] ${f.url}`);
  section("Colours", r.colours, (c) => `${c.label} [${c.kind}, hex filter ${c.hexFilter}] ${c.url}`);
  if (r.textMatchCount > 0) {
    lines.push(`${r.textMatchCount} screenshots contain the text "${r.query}": ${r.searchUrl}`);
  }
  if (lines.length === 1) lines.push("No games, series, categories, colours or screenshot text matched.");
  return lines.join("\n");
}
