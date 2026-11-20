import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { fetchGamesFirstPage, parseGameItems, type ListingGame } from "../site/listing.js";
import { appliedFilterSchema, browseInputSchema, formatApplied, type AppliedFilter } from "./browse-common.js";
import { fetchBrowsePage, formatNext, formatRange, type ListingKind } from "./browse-pagination.js";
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
    .describe("This page of matches (up to 50, or `limit`)."),
  appliedFilters: z.array(appliedFilterSchema),
  nextCursor: z.string().nullable().describe("Pass as `cursor` for the next items; null at the end of the list."),
  siteUrl: z.string().describe("The same listing on gameuidatabase.com."),
  ...freshnessOutput,
};

const GAMES: ListingKind<ListingGame> = { set: 0, fetchFirst: fetchGamesFirstPage, parseItems: parseGameItems };

export function registerBrowseGamesTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    "browse_games",
    {
      title: "Browse Game UI Database games",
      description:
        "Games on gameuidatabase.com (unofficial) that have screens matching the filters: one screen type plus " +
        "any tags (AND), platform, series, colour, on-screen text and sort, exactly as browse_screens. Filters take " +
        "names or IDs (list_filters shows them). Returns the total, 50 games per call (ID, name, logo, URL), " +
        "the filters as applied and nextCursor for the next 50 (`limit` returns fewer). Use get_game for a game's screens.",
      inputSchema: browseInputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    withToolErrors(async (args) => {
      const fetcher = ctx.fetcher.forCall({ refresh: args.refresh });
      const page = await fetchBrowsePage(ctx, fetcher, args, GAMES);
      const result = {
        total: page.total,
        items: page.items,
        appliedFilters: page.appliedFilters,
        nextCursor: page.nextCursor,
        siteUrl: page.siteUrl,
      };
      return cachedToolResult(formatGames(result, page.from), { ...result }, fetcher);
    }),
  );
}

function formatGames(
  r: { total: number; items: ListingGame[]; appliedFilters: AppliedFilter[]; nextCursor: string | null; siteUrl: string },
  from: number,
): string {
  const lines = [
    `Game UI Database games (${formatApplied(r.appliedFilters)}): ${r.total} matches${formatRange(from, r.items.length)}.`,
    `On the site: ${r.siteUrl}`,
    ...r.items.map((g) => `- ${g.name}${g.year ? ` (${g.year})` : ""} [gameId ${g.gameId}]`),
  ];
  if (r.items.length) lines.push("Use get_game with a game ID for its screens.");
  lines.push(formatNext(r.nextCursor));
  lines.push("Source: gameuidatabase.com (unofficial MCP).");
  return lines.join("\n");
}
