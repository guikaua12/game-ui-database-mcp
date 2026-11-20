import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import {
  InvalidArgumentsError,
  ParseError,
  RateLimitedError,
  SiteBlockedError,
  UnknownImageError,
} from "../errors.js";
import type { ImageRecord, ImageRegistry } from "../images/registry.js";
import type { SiteFetcher } from "../site/fetcher.js";
import { SITE_ORIGIN, screenPermalink } from "../site/urls.js";
import { freshnessOutput, staleNotice, withToolErrors } from "./result.js";

type Size = "thumb" | "full";

/** Per-call caps: a thumbnail is ~17 KB, a full image 0.3–1 MB. */
const MAX_IMAGES: Record<Size, number> = { thumb: 8, full: 3 };

const UPLOADS_HOST = new URL(SITE_ORIGIN).host;

const CREDIT =
  "Images from Game UI Database (https://www.gameuidatabase.com/) by Edd Coates, via an unofficial MCP; " +
  "for reference only. Cite the permalinks when you use them.";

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
      error: z.string().optional().describe("Why this image could not be shown (the others still are)."),
    }),
  ),
  ...freshnessOutput,
};

type ImageMeta = z.infer<z.ZodObject<typeof outputSchema>>["images"][number];

export function registerViewScreenshotsTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    "view_screenshots",
    {
      title: "View Game UI Database screenshots",
      description:
        "Look at game UI screenshots from gameuidatabase.com (unofficial). Returns each image (JPEG) with a " +
        "label: game, screen types and permalink. Pass image IDs seen in get_game or a listing (an ID this " +
        "server has not seen yet is an error), or https://www.gameuidatabase.com/uploads/ URLs. Video screens " +
        "show their poster frame; the label gives the MP4 link. Thumbnails (500x281, default) are cheap: up " +
        "to 8 per call. Full size (1920x1080) only when you need detail: up to 3 per call. An /uploads/ URL " +
        "this server has not seen is fetched as given and counts as full size unless it is a \"_thumb\" " +
        "thumbnail, a HUD crop or a logo.",
      inputSchema: {
        images: z
          .array(z.union([z.number().int().positive(), z.string()]))
          .min(1)
          .describe(
            "Image IDs and/or /uploads/ URLs. `size` applies to IDs and to URLs this server has seen; " +
              "other URLs are fetched as given (full-size files among them count towards the 3 full-size images).",
          ),
        size: z
          .enum(["thumb", "full"])
          .optional()
          .describe('"thumb" (default, max 8) or "full" (max 3). The site\'s own sizes; nothing is resized.'),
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
      const fullSize = targets.filter((t) => !isThumbnailSized(t.url)).length;
      if (fullSize > MAX_IMAGES.full) {
        throw new InvalidArgumentsError(
          `view_screenshots shows at most ${MAX_IMAGES.full} full-size images per call; ${fullSize} of these are ` +
            `full-size files (/uploads/ URLs other than "_thumb" thumbnails, HUD crops and logos count as full ` +
            `size, whatever \`size\` says). Split them over several calls, or pass image IDs to get thumbnails.`,
        );
      }
      // All at once: the scheduler's image lane caps concurrency and skips page spacing.
      const fetcher = ctx.fetcher.forCall();
      const files = await Promise.allSettled(targets.map((t) => fetchImage(fetcher, t.url)));

      // Blocked or rate-limited means the site wants us to stop: fail the whole call.
      const failures = files.flatMap((f) => (f.status === "rejected" ? [f.reason as unknown] : []));
      const fatal = failures.find((e) => e instanceof SiteBlockedError || e instanceof RateLimitedError);
      if (fatal) throw fatal;
      if (failures.length === files.length) throw failures[0];

      const content: CallToolResult["content"] = [];
      const metas: ImageMeta[] = [];
      targets.forEach((target, i) => {
        const file = files[i]!;
        const meta = describe(target);
        if (file.status === "rejected") {
          meta.error = file.reason instanceof Error ? file.reason.message : String(file.reason);
          content.push({ type: "text", text: `Could not show ${label(meta)}: ${meta.error}` });
        } else {
          content.push({ type: "text", text: label(meta) });
          content.push({ type: "image", ...file.value });
        }
        metas.push(meta);
      });
      const stale = staleNotice(fetcher);
      if (stale) content.push({ type: "text", text: stale.note });
      content.push({ type: "text", text: CREDIT });
      return { content, structuredContent: { size, images: metas, ...stale?.fields } };
    }),
  );
}

async function fetchImage(fetcher: SiteFetcher, url: string): Promise<{ data: string; mimeType: string }> {
  const res = await fetcher.getBinary(url);
  const mimeType = res.headers["content-type"]?.split(";")[0]!.trim().toLowerCase() ?? "";
  if (!mimeType.startsWith("image/")) {
    throw new ParseError(url, `the site answered with ${mimeType || "no content type"}, not an image`);
  }
  return { data: res.body.toString("base64"), mimeType };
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
  if (
    !url ||
    url.protocol !== "https:" ||
    url.host !== UPLOADS_HOST ||
    url.username ||
    url.password ||
    !normaliseUploadUrl(url).pathname.startsWith("/uploads/")
  ) {
    throw new InvalidArgumentsError(
      `"${input}" is neither an image ID nor a gameuidatabase.com image URL. view_screenshots only fetches ` +
        `${SITE_ORIGIN}/uploads/ files; pass image IDs from get_game or a listing, or their thumbUrl/imageUrl.`,
    );
  }
  return normaliseUploadUrl(url).toString();
}

/**
 * One spelling per file: the site writes some upload links with a double slash
 * (`//uploads/uxthumbs/…`), and a query string or fragment does not change a static file.
 */
function normaliseUploadUrl(input: string | URL): URL {
  const url = new URL(input);
  url.pathname = url.pathname.replace(/\/{2,}/g, "/");
  url.search = "";
  url.hash = "";
  return url;
}

/** Thumbnails (`_thumb.jpg`, video posters too), HUD-element crops and logos: small files. */
function isThumbnailSized(url: string): boolean {
  const path = new URL(url).pathname;
  return /_thumb\.[a-z]+$/i.test(path) || /^\/uploads\/(uxthumbs|logo)\//.test(path);
}

function indexByUrl(registry: ImageRegistry): Map<string, ImageRecord> {
  const index = new Map<string, ImageRecord>();
  for (const record of registry.entries()) {
    for (const url of [record.thumbUrl, record.imageUrl, record.videoUrl]) {
      if (url) index.set(normaliseUploadUrl(url).toString(), record);
    }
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
