import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { fetchScreensFirstPage, listingPageUrl, type ListingScreen } from "../site/listing.js";
import { screenPermalink } from "../site/urls.js";
import { appliedFilterSchema, browseInputSchema, formatApplied, resolveBrowse, type AppliedFilter } from "./browse-common.js";
import { cachedToolResult, freshnessOutput, withToolErrors } from "./result.js";

const itemSchema = z.object({
  imageId: z.number().int(),
  gameId: z.number().int(),
  gameName: z.string(),
  thumbUrl: z.string(),
  imageUrl: z.string().describe("Full-size JPEG; for videos, the poster frame."),
  width: z.number().int().optional(),
  height: z.number().int().optional(),
  isVideo: z.boolean(),
  videoUrl: z.string().optional().describe("MP4, videos only."),
  permalink: z.string(),
});

const outputSchema = {
  total: z.number().int().describe("Screens matching the filters."),
  items: z.array(itemSchema).describe("The first page of matches (up to 50)."),
  appliedFilters: z.array(appliedFilterSchema),
  siteUrl: z.string().describe("The same listing on gameuidatabase.com."),
  ...freshnessOutput,
};

type Item = z.infer<typeof itemSchema>;

export function registerBrowseScreensTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    "browse_screens",
    {
      title: "Browse Game UI Database screens",
      description:
        "Individual game UI screenshots and videos on gameuidatabase.com (unofficial), filtered by one screen " +
        "type plus any tags (AND), platform, series, colour (hue and shade, or a hex code), on-screen text and sort. " +
        "Filters take names or IDs " +
        "(list_filters shows them). Returns the total, the first 50 screens (image ID, game, image URLs, size, " +
        "video flag, permalink) and the filters as applied. Image IDs work with view_screenshots and " +
        "get_screenshot_details.",
      inputSchema: browseInputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    withToolErrors(async (args) => {
      const fetcher = ctx.fetcher.forCall({ refresh: args.refresh });
      const resolved = await resolveBrowse(ctx, args, fetcher);
      const page = await fetchScreensFirstPage(fetcher, resolved.query);
      ctx.images.record(page.items.map((s) => ({ ...s })));
      const result = {
        total: page.total,
        items: page.items.map(toItem),
        appliedFilters: resolved.applied(page.seriesName),
        siteUrl: listingPageUrl({ ...resolved.query, set: 1 }),
      };
      return cachedToolResult(formatScreens(result), { ...result }, fetcher);
    }),
  );
}

function toItem(s: ListingScreen): Item {
  return { ...s, permalink: screenPermalink(s.gameId, s.imageId) };
}

function formatScreens(r: { total: number; items: Item[]; appliedFilters: AppliedFilter[]; siteUrl: string }): string {
  const lines = [
    `Game UI Database screens (${formatApplied(r.appliedFilters)}): ${r.total} matches` +
      (r.items.length ? `, showing 1-${r.items.length}.` : "."),
    `On the site: ${r.siteUrl}`,
  ];
  for (const s of r.items) {
    lines.push(`- ${s.imageId}${s.isVideo ? " [video]" : ""}: ${s.gameName} [gameId ${s.gameId}]`);
  }
  if (r.items.length) {
    lines.push(
      "Image IDs work with view_screenshots and get_screenshot_details; URLs and permalinks are in the structured result.",
    );
  }
  lines.push("Source: gameuidatabase.com (unofficial MCP).");
  return lines.join("\n");
}
