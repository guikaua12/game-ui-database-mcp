import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { fetchGamesFirstPage, listingPageUrl, type ListingGame } from "../site/listing.js";
import { appliedFilterSchema, browseInputSchema, formatApplied, resolveBrowse, type AppliedFilter } from "./browse-common.js";
import { cachedToolResult, freshnessOutput, withToolErrors } from "./result.js";

const outputSchema = {
  total: z.number().int().describe("Games matching the filters."),
  items: z
    .array(
      z.object({
        gameId: z.number().int(),
        name: z.string(),
        year: z.number().int().optional().describe("Shown by the site only when sorting by release date."),
        logoUrl: z.string().optional(),
        url: z.string(),
      }),
    )
    .describe("The first page of matches (up to 50)."),
  appliedFilters: z.array(appliedFilterSchema),
  siteUrl: z.string().describe("The same listing on gameuidatabase.com."),
  ...freshnessOutput,
};

export function registerBrowseGamesTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    "browse_games",
    {
      title: "Browse Game UI Database games",
      description:
        "Games on gameuidatabase.com (unofficial) that have screens matching the filters: one screen type plus " +
        "any tags (AND), platform, series, colour, on-screen text and sort, exactly as browse_screens. Filters take " +
        "names or IDs (list_filters shows them). Returns the total, the first 50 games (ID, name, logo, URL) " +
        "and the filters as applied. Use get_game for a game's screens.",
      inputSchema: browseInputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    withToolErrors(async (args) => {
      const fetcher = ctx.fetcher.forCall({ refresh: args.refresh });
      const resolved = await resolveBrowse(ctx, args, fetcher);
      const page = await fetchGamesFirstPage(fetcher, resolved.query);
      const result = {
        total: page.total,
        items: page.items,
        appliedFilters: resolved.applied(page.seriesName),
        siteUrl: listingPageUrl({ ...resolved.query, set: 0 }),
      };
      return cachedToolResult(formatGames(result), { ...result }, fetcher);
    }),
  );
}

function formatGames(r: { total: number; items: ListingGame[]; appliedFilters: AppliedFilter[]; siteUrl: string }): string {
  const lines = [
    `Game UI Database games (${formatApplied(r.appliedFilters)}): ${r.total} matches` +
      (r.items.length ? `, showing 1-${r.items.length}.` : "."),
    `On the site: ${r.siteUrl}`,
    ...r.items.map((g) => `- ${g.name}${g.year ? ` (${g.year})` : ""} [gameId ${g.gameId}]`),
  ];
  if (r.items.length) lines.push("Use get_game with a game ID for its screens.");
  lines.push("Source: gameuidatabase.com (unofficial MCP).");
  return lines.join("\n");
}
