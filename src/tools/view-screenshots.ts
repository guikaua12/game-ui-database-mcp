import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { InvalidArgumentsError } from "../errors.js";
import type { ImageRecord } from "../images/registry.js";
import { screenPermalink } from "../site/urls.js";
import { withToolErrors } from "./result.js";

type Size = "thumb" | "full";

/** Per-call caps: a thumbnail is ~17 KB, a full image 0.3–1 MB. */
const MAX_IMAGES: Record<Size, number> = { thumb: 8, full: 3 };

/** One image to show: where to fetch it, plus what the registry knows about it. */
interface Target {
  url: string;
  record?: ImageRecord;
}

const outputSchema = {
  size: z.enum(["thumb", "full"]),
  images: z.array(
    z.object({
      imageId: z.number().int().optional(),
      gameId: z.number().int().optional(),
      gameName: z.string().optional(),
      screenTypes: z.array(z.object({ id: z.number().int(), name: z.string() })).optional(),
      url: z.string().describe("The image file returned."),
      isVideo: z.boolean().optional(),
      videoUrl: z.string().optional().describe("MP4, videos only (the image is its poster frame)."),
      permalink: z.string().optional(),
    }),
  ),
};

type ImageMeta = z.infer<z.ZodObject<typeof outputSchema>>["images"][number];

export function registerViewScreenshotsTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    "view_screenshots",
    {
      title: "View Game UI Database screenshots",
      description:
        "Look at game UI screenshots from gameuidatabase.com (unofficial). Returns each image (JPEG) with a " +
        "label: game, screen types and permalink. Pass image IDs from get_game or a listing, or " +
        "https://www.gameuidatabase.com/uploads/ URLs.",
      inputSchema: {
        images: z.array(z.union([z.number().int(), z.string()])).describe("Image IDs and/or /uploads/ URLs."),
        size: z.enum(["thumb", "full"]).optional(),
      },
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    withToolErrors(async ({ images, size = "thumb" }) => {
      const max = MAX_IMAGES[size];
      if (images.length > max) {
        throw new InvalidArgumentsError(
          `view_screenshots shows at most ${max} ${size === "thumb" ? "thumbnails" : "full-size images"} per call ` +
            `(got ${images.length}). Split them over several calls` +
            (size === "full" ? ', or use size "thumb" (up to 8).' : "."),
        );
      }
      const targets = images.map((image): Target => {
        const record = ctx.images.get(Number(image))!;
        return { url: size === "full" ? record.imageUrl : record.thumbUrl, record };
      });
      const files = await Promise.all(targets.map((t) => ctx.fetcher.getBinary(t.url)));

      const content: CallToolResult["content"] = [];
      const metas: ImageMeta[] = [];
      targets.forEach((target, i) => {
        const meta = describe(target);
        metas.push(meta);
        content.push({ type: "text", text: label(meta) });
        content.push({ type: "image", data: files[i]!.body.toString("base64"), mimeType: "image/jpeg" });
      });
      return { content, structuredContent: { size, images: metas } };
    }),
  );
}

function describe({ url, record }: Target): ImageMeta {
  if (!record) return { url };
  return {
    imageId: record.imageId,
    gameId: record.gameId,
    ...(record.gameName !== undefined ? { gameName: record.gameName } : {}),
    ...(record.screenTypes !== undefined ? { screenTypes: record.screenTypes } : {}),
    url,
    isVideo: record.isVideo,
    ...(record.videoUrl ? { videoUrl: record.videoUrl } : {}),
    permalink: screenPermalink(record.gameId, record.imageId),
  };
}

function label(meta: ImageMeta): string {
  const parts = [meta.gameName ?? (meta.gameId !== undefined ? `gameId ${meta.gameId}` : meta.url)];
  if (meta.imageId !== undefined) parts[0] += ` [image ${meta.imageId}]`;
  if (meta.screenTypes?.length) parts.push(meta.screenTypes.map((t) => t.name).join(", "));
  if (meta.permalink) parts.push(meta.permalink);
  return parts.join(" · ");
}
