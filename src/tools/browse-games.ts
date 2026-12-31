import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import type { ListingGame } from "../site/listing.js";
import { browseInputSchema } from "./browse-common.js";
import { browseOutputSchema, browseResult, fetchBrowsePage } from "./browse-pagination.js";
import { withToolErrors } from "./result.js";

const itemSchema = z.object({
  gameId: z.number().int(),
  name: z.string(),
  year: z.number().int().optional().describe("Shown by the site only when sorting by release date."),
  logoUrl: z.string().optional(),
  url: z.string(),
});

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
      outputSchema: browseOutputSchema("Games", itemSchema),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    withToolErrors(async (args) => {
      const fetcher = ctx.fetcher.forCall({ refresh: args.refresh });
      const page = await fetchBrowsePage(ctx, fetcher, args, "games");
      return browseResult(page, page.items, fetcher, {
        what: "games",
        line: (g: ListingGame) => `- ${g.name}${g.year ? ` (${g.year})` : ""} [gameId ${g.gameId}]`,
        hint: "Use get_game with a game ID for its screens.",
      });
    }),
  );
}
