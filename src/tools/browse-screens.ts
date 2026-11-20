import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { fetchScreensFirstPage, parseScreenItems, type ListingScreen } from "../site/listing.js";
import { screenPermalink } from "../site/urls.js";
import { appliedFilterSchema, browseInputSchema, formatApplied, type AppliedFilter } from "./browse-common.js";
import { fetchBrowsePage, formatNext, formatRange, type ListingKind } from "./browse-pagination.js";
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
  items: z.array(itemSchema).describe("This page of matches (up to 50, or `limit`)."),
  appliedFilters: z.array(appliedFilterSchema),
  nextCursor: z.string().nullable().describe("Pass as `cursor` for the next items; null at the end of the list."),
  siteUrl: z.string().describe("The same listing on gameuidatabase.com."),
  ...freshnessOutput,
};

const SCREENS: ListingKind<ListingScreen> = { set: 1, fetchFirst: fetchScreensFirstPage, parseItems: parseScreenItems };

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
        "(list_filters shows them). Returns the total, 50 screens per call (image ID, game, image URLs, size, " +
        "video flag, permalink), the filters as applied and nextCursor for the next 50 (`limit` returns " +
        "fewer). Image IDs work with view_screenshots and get_screenshot_details.",
      inputSchema: browseInputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    withToolErrors(async (args) => {
      const fetcher = ctx.fetcher.forCall({ refresh: args.refresh });
      const page = await fetchBrowsePage(ctx, fetcher, args, SCREENS);
      ctx.images.record(page.items.map((s) => ({ ...s })));
      const result = {
        total: page.total,
        items: page.items.map(toItem),
        appliedFilters: page.appliedFilters,
        nextCursor: page.nextCursor,
        siteUrl: page.siteUrl,
      };
      return cachedToolResult(formatScreens(result, page.from), { ...result }, fetcher);
    }),
  );
}

function toItem(s: ListingScreen): Item {
  return { ...s, permalink: screenPermalink(s.gameId, s.imageId) };
}

function formatScreens(
  r: { total: number; items: Item[]; appliedFilters: AppliedFilter[]; nextCursor: string | null; siteUrl: string },
  from: number,
): string {
  const lines = [
    `Game UI Database screens (${formatApplied(r.appliedFilters)}): ${r.total} matches${formatRange(from, r.items.length)}.`,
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
  lines.push(formatNext(r.nextCursor));
  lines.push("Source: gameuidatabase.com (unofficial MCP).");
  return lines.join("\n");
}
