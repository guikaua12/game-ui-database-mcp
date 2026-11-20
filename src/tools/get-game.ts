import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import type { ImageRecord, ImageRegistry, ScreenTypeRef } from "../images/registry.js";
import { fetchGameOverview, type GameOverview } from "../site/game.js";
import { fetchGameHud, fetchGameVideos, type HudTab, type VideoTab } from "../site/game-tabs.js";
import { screenPermalink } from "../site/urls.js";
import { cachedToolResult, freshnessOutput, withToolErrors } from "./result.js";

const idName = z.object({ id: z.number().int(), name: z.string() });

const screenSchema = z.object({
  imageId: z.number().int(),
  sections: z.array(z.string()).describe("Every Overview section this screen appears in."),
  screenTypes: z.array(idName).describe("Screen types, merged across all its sections."),
  thumbUrl: z.string(),
  imageUrl: z.string().describe("Full-size JPEG; for videos, the poster frame."),
  width: z.number().int().optional(),
  height: z.number().int().optional(),
  isVideo: z.boolean(),
  videoUrl: z.string().optional().describe("MP4, videos only."),
  timestamp: z.number().optional().describe("Videos: seconds into the video this card points at."),
  permalink: z.string(),
});

const hudItemSchema = z.object({
  imageId: z.number().int().describe("The full screenshot the crop comes from."),
  cropUrl: z.string().describe("The HUD-element crop (or the screenshot's thumbnail when the site has no crop)."),
  cropped: z.boolean(),
  thumbUrl: z.string(),
  imageUrl: z.string().describe("Full-size JPEG; for videos, the poster frame."),
  width: z.number().int().optional(),
  height: z.number().int().optional(),
  isVideo: z.literal(true).optional().describe("Present when the HUD element is shown in a video."),
  videoUrl: z.string().optional().describe("MP4, videos only."),
  timestamp: z.number().optional().describe("Videos: seconds into the video where the element shows."),
  permalink: z.string(),
});

const videoSchema = z.object({
  imageId: z.number().int(),
  videoUrl: z.string().describe("MP4."),
  posterUrl: z.string().describe("Poster frame (JPEG); view it with view_screenshots by image ID."),
  width: z.number().int().optional(),
  height: z.number().int().optional(),
  screenTypes: z.array(idName).optional().describe("From the game's Overview; absent when unknown."),
  sections: z.array(z.string()).describe('Tab sections it appears in ("Menu Navigation", "Screen Transitions", ...).'),
  moments: z
    .array(
      z.object({
        section: z.string(),
        timestamp: z.number().describe("Seconds into the video."),
        posterUrl: z.string().describe("Frame at that moment."),
        tags: z.array(idName).describe("Video transition/animation tags (tag IDs)."),
      }),
    )
    .describe("Documented transitions and animations, each at a point in the video."),
  permalink: z.string(),
});

const TABS = ["overview", "hud", "videos"] as const;
type Tab = (typeof TABS)[number];

const outputSchema = {
  id: z.number().int(),
  name: z.string(),
  year: z.number().int().nullable(),
  platform: idName.optional(),
  series: idName.optional(),
  contributor: z.object({ name: z.string(), url: z.string().optional() }).optional(),
  tags: z.record(z.string(), z.array(idName)).describe("Tag badges grouped by filter dimension."),
  related: z.array(z.object({ id: z.number().int(), name: z.string(), logoUrl: z.string().optional(), url: z.string() })),
  youtubeUrl: z.string().optional(),
  headerImageUrl: z.string().optional().describe("The page's hero screenshot (the game page carries no logo)."),
  url: z.string(),
  screenCount: z.number().int().optional().describe("Unique Overview screens."),
  sections: z.array(
    z.object({
      title: z.string(),
      screens: z.array(screenSchema).describe("Screens whose first appearance is in this section."),
      repeats: z
        .array(z.object({ imageId: z.number().int(), screenTypes: z.array(idName), timestamp: z.number().optional() }))
        .describe("Screens already returned under an earlier section, with the screen types this section gives them."),
    }),
  ).optional().describe('Overview screens by section (include "overview").'),
  hud: z
    .array(
      z.object({
        category: z.string(),
        screenTypeId: z.number().int().optional().describe("The HUD category's screen-type ID."),
        items: z.array(hudItemSchema),
      }),
    )
    .optional()
    .describe('HUD & Gameplay tab: HUD-element crops by HUD category (include "hud"); [] when the game has none.'),
  videos: z
    .array(videoSchema)
    .optional()
    .describe('Menu Flow & Animation tab: each video once (include "videos"); [] when the game has none.'),
  ...freshnessOutput,
};

type Screen = z.infer<typeof screenSchema>;
const outputObject = z.object(outputSchema);
type GameResult = z.infer<typeof outputObject>;

export function registerGetGameTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    "get_game",
    {
      title: "Get a game from Game UI Database",
      description:
        "A game's page on gameuidatabase.com (unofficial): name, year, platform, series, contributor, tags " +
        "grouped by filter dimension, related titles, YouTube footage; every Overview screen grouped by " +
        "the site's sections (Title and Settings, HUD and Overlays, ...) with its screen types and image " +
        "URLs (a screen shown in several sections is returned once and listed in all of them); the HUD " +
        "tab's HUD-element crops grouped by HUD category; and the Menu Flow & Animation videos (MP4 + " +
        "poster, with timestamped transitions and animations). Use `include` to fetch less. Get game IDs " +
        "from the search tool.",
      inputSchema: {
        gameId: z.number().int().positive().describe("The site's game ID (gameData.php?id=<gameId>)."),
        include: z
          .array(z.enum(TABS))
          .optional()
          .describe(
            'Which parts of the game page to return (default: all). "overview": screens by section; ' +
              '"hud": HUD-element crops by HUD category; "videos": menu-flow and animation videos. ' +
              "Each tab is one extra site request. Game metadata is always returned.",
          ),
        refresh: z.boolean().optional().describe("Skip cached data and ask the site again."),
      },
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    withToolErrors(async ({ gameId, include, refresh }) => {
      const fetcher = ctx.fetcher.forCall({ refresh });
      const wanted = new Set<Tab>(include ?? TABS);
      // Strictly one after another: the main page first (metadata, unknown-game check),
      // then each requested tab; the first failure stops the rest.
      const game = await fetchGameOverview(fetcher, await ctx.taxonomy.get(), gameId);
      ctx.images.record(game.images);
      let hud: HudTab | undefined;
      if (wanted.has("hud")) {
        hud = await fetchGameHud(fetcher, gameId);
        ctx.images.record(hud.images.map((image) => ({ ...image, gameName: game.name })));
      }
      let videos: VideoTab | undefined;
      if (wanted.has("videos")) {
        videos = await fetchGameVideos(fetcher, gameId);
        const { momentOnly } = videos;
        ctx.images.record(
          videos.images
            // A moment's frame never replaces a poster already known (e.g. from the Overview).
            .filter((image) => !momentOnly.has(image.imageId) || !ctx.images.get(image.imageId))
            .map((image) => ({ ...image, gameName: game.name })),
        );
      }
      const result: GameResult = {
        ...buildResult(game, ctx.images, wanted.has("overview")),
        ...(hud ? { hud: buildHud(hud, ctx.images) } : {}),
        ...(videos ? { videos: buildVideos(videos, ctx.images) } : {}),
      };
      return cachedToolResult(formatGame(result), { ...result }, fetcher);
    }),
  );
}

/** Screens come back out of the image registry: what get_game shows is what other tools can resolve. */
function buildResult(game: GameOverview, registry: ImageRegistry, withOverview: boolean): GameResult {
  const { images: _images, sections: _sections, ...meta } = game;
  if (!withOverview) return meta;

  const sectionsOf = new Map<number, string[]>();
  for (const section of game.sections) {
    for (const { imageId } of section.entries) {
      const titles = sectionsOf.get(imageId) ?? [];
      if (!titles.includes(section.title)) titles.push(section.title);
      sectionsOf.set(imageId, titles);
    }
  }

  const emitted = new Set<number>();
  const sections = game.sections.map((section) => {
    const screens: Screen[] = [];
    const repeats: NonNullable<GameResult["sections"]>[number]["repeats"] = [];
    for (const entry of section.entries) {
      const timestamp = entry.timestamp !== undefined ? { timestamp: entry.timestamp } : {};
      if (emitted.has(entry.imageId)) {
        repeats.push({ imageId: entry.imageId, screenTypes: entry.screenTypes, ...timestamp });
        continue;
      }
      emitted.add(entry.imageId);
      const image = registered(registry, game.images, entry.imageId);
      screens.push({
        imageId: image.imageId,
        sections: sectionsOf.get(image.imageId)!,
        screenTypes: image.screenTypes ?? [],
        thumbUrl: image.thumbUrl,
        imageUrl: image.imageUrl,
        ...(image.width !== undefined ? { width: image.width, height: image.height } : {}),
        isVideo: image.isVideo,
        ...(image.videoUrl ? { videoUrl: image.videoUrl } : {}),
        ...timestamp,
        permalink: screenPermalink(image.gameId, image.imageId),
      });
    }
    return { title: section.title, screens, repeats };
  });

  return { ...meta, screenCount: emitted.size, sections };
}

function buildHud(tab: HudTab, registry: ImageRegistry): NonNullable<GameResult["hud"]> {
  return tab.categories.map(({ category, screenTypeId, items }) => ({
    category,
    ...(screenTypeId !== undefined ? { screenTypeId } : {}),
    items: items.map((item) => {
      const image = registered(registry, tab.images, item.imageId);
      return {
        imageId: item.imageId,
        cropUrl: item.cropUrl,
        cropped: item.cropped,
        thumbUrl: image.thumbUrl,
        imageUrl: image.imageUrl,
        ...(image.width !== undefined ? { width: image.width, height: image.height } : {}),
        ...(image.isVideo ? { isVideo: true as const, videoUrl: image.videoUrl } : {}),
        ...(item.timestamp !== undefined ? { timestamp: item.timestamp } : {}),
        permalink: screenPermalink(image.gameId, image.imageId),
      };
    }),
  }));
}

function buildVideos(tab: VideoTab, registry: ImageRegistry): NonNullable<GameResult["videos"]> {
  return tab.videos.map(({ imageId, sections, moments }) => {
    const image = registered(registry, tab.images, imageId);
    return {
      imageId,
      videoUrl: image.videoUrl!,
      posterUrl: image.thumbUrl,
      ...(image.width !== undefined ? { width: image.width, height: image.height } : {}),
      ...(image.screenTypes ? { screenTypes: image.screenTypes } : {}),
      sections,
      moments,
      permalink: screenPermalink(image.gameId, imageId),
    };
  });
}

/**
 * The image as the registry knows it (merged with every earlier sighting), else as parsed in
 * this call: the handler records every parsed image before building the result.
 */
function registered(registry: ImageRegistry, parsed: ImageRecord[], imageId: number): ImageRecord {
  return registry.get(imageId) ?? parsed.find((image) => image.imageId === imageId)!;
}

function formatGame(g: GameResult): string {
  const header = [g.year ? `${g.name} (${g.year})` : g.name];
  if (g.platform) header.push(g.platform.name);
  if (g.series) header.push(`${g.series.name} series [series ${g.series.id}]`);
  const lines = [`${header.join(" · ")} [gameId ${g.id}] ${g.url}`];
  if (g.contributor) lines.push(`Contributor: ${g.contributor.name}`);
  const tagLines = Object.entries(g.tags).map(
    ([dimension, tags]) => `  ${dimension}: ${tags.map((t) => `${t.name} (${t.id})`).join(", ")}`,
  );
  if (tagLines.length) lines.push("Tags (tag IDs):", ...tagLines);
  if (g.youtubeUrl) lines.push(`Gameplay footage: ${g.youtubeUrl}`);
  if (g.related.length) {
    lines.push(`Related titles: ${g.related.map((r) => `${r.name} [gameId ${r.id}]`).join(", ")}`);
  }

  const types = (list: ScreenTypeRef[]) => list.map((t) => t.name).join(", ") || "no screen type";
  if (g.sections) {
    lines.push(
      "",
      `${g.screenCount} Overview screens in ${g.sections.length} sections ` +
        "(image IDs work with view_screenshots and get_screenshot_details):",
    );
    for (const section of g.sections) {
      lines.push(`## ${section.title} (${section.screens.length + section.repeats.length})`);
      for (const s of section.screens) {
        const flags = [s.isVideo ? "video" : "", s.sections.length > 1 ? `also in ${s.sections.slice(1).join(", ")}` : ""]
          .filter(Boolean)
          .join("; ");
        lines.push(`- ${s.imageId}${flags ? ` [${flags}]` : ""}: ${types(s.screenTypes)}`);
      }
      for (const r of section.repeats) lines.push(`- ${r.imageId} [repeat, listed above]: ${types(r.screenTypes)}`);
    }
  }

  if (g.hud && !g.hud.length) {
    lines.push("", "No HUD & Gameplay elements for this game.");
  } else if (g.hud) {
    const crops = g.hud.reduce((n, c) => n + c.items.length, 0);
    lines.push(
      "",
      `${crops} HUD elements in ${g.hud.length} HUD categories ` +
        "(image ID = the full screenshot; view a crop by passing its URL to view_screenshots):",
    );
    for (const category of g.hud) {
      lines.push(`## HUD: ${category.category} (${category.items.length})`);
      for (const item of category.items) {
        if (item.isVideo) {
          const at = item.timestamp !== undefined ? ` @ ${item.timestamp.toFixed(1)}s` : "";
          lines.push(`- ${item.imageId} [video${at}]: frame ${item.cropUrl}`);
        } else {
          lines.push(`- ${item.imageId}: ${item.cropped ? "crop" : "whole screenshot"} ${item.cropUrl}`);
        }
      }
    }
  }

  if (g.videos) {
    if (!g.videos.length) {
      lines.push("", "No Menu Flow & Animation videos for this game.");
    } else {
      lines.push(
        "",
        `${g.videos.length} videos (Menu Flow & Animation; view the poster with view_screenshots by image ID):`,
      );
      for (const v of g.videos) {
        lines.push(`- ${v.imageId}: ${v.videoUrl} (poster ${v.posterUrl})`);
        if (v.screenTypes?.length) lines.push(`  screen types: ${types(v.screenTypes)}`);
        if (v.moments.length) {
          const moments = v.moments.map(
            (m) =>
              `${m.tags.map((t) => t.name).join(", ") || m.section} @ ${m.timestamp.toFixed(1)}s` +
              (m.tags.length ? ` [tag ${m.tags.map((t) => t.id).join(",")}]` : ""),
          );
          lines.push(`  moments: ${moments.join("; ")}`);
        }
      }
    }
  }

  lines.push("", `Source: gameuidatabase.com (unofficial MCP). Screen permalink: ${g.url}&autoload=<imageId>`);
  return lines.join("\n");
}
