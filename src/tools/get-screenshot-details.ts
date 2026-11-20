import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { fetchInspector, inspectorUrl } from "../site/inspector.js";
import { toolResult, withToolErrors } from "./result.js";

const outputSchema = {
  imageId: z.number().int(),
  palette: z
    .array(
      z.object({
        hex: z.string().describe("Six lowercase hex digits, no '#'."),
        colourName: z.string().optional().describe("Hue name; absent for neutral colours the site leaves unnamed."),
        shadeName: z.string().optional(),
        hueId: z.number().int().describe("Hue ID: the A of the site's colour filter hex=A-B-C."),
        shadeId: z.number().int().describe("Shade ID: the B of hex=A-B-C."),
        percent: z
          .number()
          .describe("The site's share for this swatch, in percent. The listed swatches need not add up to 100."),
        accent: z.boolean().describe("The site marks this as an accent colour."),
      }),
    )
    .describe("The screen's main colours, in the site's order."),
  harmony: z.string().optional().describe("Colour harmony, e.g. 'Near-Tetradic'."),
  harmonyDescription: z.string().optional(),
  visualTags: z
    .array(
      z.object({
        id: z.number().int().describe("Tag ID (browse filter tag=<id>)."),
        dimension: z.string().optional().describe("Taxonomy dimension of the tag, e.g. 'ui_elements'."),
        description: z.string(),
      }),
    )
    .describe("Visual properties of the screen."),
  screenTypes: z.array(z.object({ id: z.number().int(), name: z.string(), description: z.string() })),
  text: z.string().describe("Text found in the screenshot (OCR), one line per detected line; empty if none."),
  inspectorUrl: z.string(),
};

export function registerGetScreenshotDetailsTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    "get_screenshot_details",
    {
      title: "Inspect a screenshot on Game UI Database",
      description:
        "One screen's inspector data from gameuidatabase.com (unofficial), to analyse its design without " +
        "looking at it: palette (hex, colour and shade names and IDs, share in percent, accent flag), colour " +
        "harmony, visual-property tags, screen types with descriptions, and the text inside the screenshot " +
        "(OCR). Image IDs come from get_game or the browse tools.",
      inputSchema: {
        imageId: z.number().int().positive().describe("The site's image ID (data-imageid / autoload=<imageId>)."),
        refresh: z.boolean().optional().describe("Skip cached data and ask the site again."),
      },
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    withToolErrors(async ({ imageId }) => {
      const details = await fetchInspector(ctx.fetcher, imageId);
      if (!details) throw new Error(`no image ${imageId}`);
      const result = { ...details, inspectorUrl: inspectorUrl(imageId) };
      return toolResult(formatDetails(result), result);
    }),
  );
}

type Result = z.infer<z.ZodObject<typeof outputSchema>>;

function formatDetails(d: Result): string {
  const lines = [`Screen ${d.imageId} on gameuidatabase.com`];
  if (d.palette.length) {
    lines.push("Palette:");
    for (const c of d.palette) {
      const name = [c.colourName, c.shadeName && `(${c.shadeName})`].filter(Boolean).join(" ") || "unnamed neutral";
      lines.push(`- #${c.hex} ${name}, ${c.percent}%${c.accent ? ", accent" : ""} [hue ${c.hueId}, shade ${c.shadeId}]`);
    }
  }
  if (d.harmony) lines.push(`Harmony: ${d.harmony}${d.harmonyDescription ? ` (${d.harmonyDescription})` : ""}`);
  if (d.visualTags.length) {
    lines.push("Visual properties:", ...d.visualTags.map((t) => `- ${t.description} [tag ${t.id}]`));
  }
  if (d.screenTypes.length) {
    lines.push("Screen types:", ...d.screenTypes.map((t) => `- ${t.name} [screenType ${t.id}]: ${t.description}`));
  }
  lines.push(d.text ? `Text (OCR): ${d.text.replace(/\n/g, " ")}` : "Text (OCR): none");
  lines.push(`Source: ${d.inspectorUrl} (gameuidatabase.com, unofficial MCP)`);
  return lines.join("\n");
}
