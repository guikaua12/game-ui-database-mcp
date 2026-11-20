import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import type { ListingScreen } from "../site/listing.js";
import { screenPermalink } from "../site/urls.js";
import { browseInputSchema } from "./browse-common.js";
import { browseOutputSchema, browseResult, fetchBrowsePage } from "./browse-pagination.js";
import { withToolErrors } from "./result.js";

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
      outputSchema: browseOutputSchema("Screens", itemSchema),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    withToolErrors(async (args) => {
      const fetcher = ctx.fetcher.forCall({ refresh: args.refresh });
      const page = await fetchBrowsePage(ctx, fetcher, args, "screens");
      ctx.images.record(page.items.map((s) => ({ ...s })));
      return browseResult(page, page.items.map(toItem), fetcher, {
        what: "screens",
        line: (s) => `- ${s.imageId}${s.isVideo ? " [video]" : ""}: ${s.gameName} [gameId ${s.gameId}]`,
        hint: "Image IDs work with view_screenshots and get_screenshot_details; URLs and permalinks are in the structured result.",
      });
    }),
  );
}

function toItem(s: ListingScreen): Item {
  return { ...s, permalink: screenPermalink(s.gameId, s.imageId) };
}
