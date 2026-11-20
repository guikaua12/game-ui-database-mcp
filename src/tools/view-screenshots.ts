import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { InvalidArgumentsError, UnknownImageError } from "../errors.js";
import type { ImageRecord, ImageRegistry } from "../images/registry.js";
import { SITE_ORIGIN, screenPermalink } from "../site/urls.js";
import { withToolErrors } from "./result.js";

type Size = "thumb" | "full";

/** Per-call caps: a thumbnail is ~17 KB, a full image 0.3–1 MB. */
const MAX_IMAGES: Record<Size, number> = { thumb: 8, full: 3 };

const UPLOADS_HOST = new URL(SITE_ORIGIN).host;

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
      const targets = resolveTargets(images, size, ctx.images);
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

/**
 * Turn the requested images into files to fetch, validating everything before any
 * request goes out. Image IDs (numbers or digit strings) come from the registry; a URL
 * the registry knows is treated like its image ID (so `size` applies); any other
 * `/uploads/` URL is fetched as given.
 */
function resolveTargets(images: (number | string)[], size: Size, registry: ImageRegistry): Target[] {
  const pick = (record: ImageRecord): Target => ({
    url: size === "full" ? record.imageUrl : record.thumbUrl,
    record,
  });

  let byUrl: Map<string, ImageRecord> | undefined;
  const unknownIds: number[] = [];
  const targets = images.map((image): Target | undefined => {
    const id = typeof image === "number" ? image : /^\s*\d+\s*$/.test(image) ? Number(image) : undefined;
    if (id !== undefined) {
      const record = registry.get(id);
      if (!record) unknownIds.push(id);
      return record && pick(record);
    }

    const url = siteImageUrl(image as string);
    byUrl ??= indexByUrl(registry);
    const record = byUrl.get(url);
    if (record) return pick(record);
    if (/\.mp4$/i.test(new URL(url).pathname)) {
      throw new InvalidArgumentsError(
        `${image} is a video file; view_screenshots shows images only. Pass the video's image ID ` +
          `(it shows the poster frame) or its poster URL (the "_thumb.jpg" next to the MP4).`,
      );
    }
    return { url };
  });

  if (unknownIds.length) throw new UnknownImageError(unknownIds);
  return targets as Target[];
}

/** Normalise and check a URL: only https://www.gameuidatabase.com/uploads/ files. */
function siteImageUrl(input: string): string {
  let url: URL | undefined;
  try {
    url = new URL(input.trim());
  } catch {
    // not a URL
  }
  // The site writes some upload links with a double slash (//uploads/uxthumbs/...).
  const path = url?.pathname.replace(/^\/{2,}/, "/");
  if (
    !url ||
    url.protocol !== "https:" ||
    url.host !== UPLOADS_HOST ||
    url.username ||
    url.password ||
    !path!.startsWith("/uploads/")
  ) {
    throw new InvalidArgumentsError(
      `"${input}" is neither an image ID nor a gameuidatabase.com image URL. view_screenshots only fetches ` +
        `${SITE_ORIGIN}/uploads/ files; pass image IDs from get_game or a listing, or their thumbUrl/imageUrl.`,
    );
  }
  return url.toString();
}

function indexByUrl(registry: ImageRegistry): Map<string, ImageRecord> {
  const index = new Map<string, ImageRecord>();
  for (const record of registry.entries()) {
    for (const url of [record.thumbUrl, record.imageUrl, record.videoUrl]) if (url) index.set(url, record);
  }
  return index;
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
  if (meta.videoUrl) parts.push(`VIDEO: this image is its poster frame; MP4: ${meta.videoUrl}`);
  return parts.join(" · ");
}
