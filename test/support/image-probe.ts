/**
 * TEMPORARY test-only tool, registered through `createServer({ extraTools })`.
 *
 * No production tool fetches `/uploads/` images yet (`view_screenshots` arrives with
 * ticket #4), so the image lane of the polite scheduler is exercised through this
 * thinnest possible tool adapter: it fetches every URL it is given at once via
 * `ctx.fetcher.getBinary` (exactly what a real image tool will do) and reports sizes.
 *
 * #4: once `view_screenshots` exists, rewrite the politeness tests that use this probe
 * to call `view_screenshots` instead, then delete this file and the `extraTools` option.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../../src/context.js";
import { toolResult, withToolErrors } from "../../src/tools/result.js";

export const IMAGE_PROBE_TOOL = "test_fetch_images";

export function registerImageProbeTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    IMAGE_PROBE_TOOL,
    {
      description: "Test-only: fetch several site images concurrently.",
      inputSchema: { urls: z.array(z.string()).min(1) },
    },
    withToolErrors(async ({ urls }) => {
      const images = await Promise.all(urls.map((url) => ctx.fetcher.getBinary(url)));
      const bytes = images.map((img) => img.body.length);
      return toolResult(`fetched ${images.length} images`, { bytes });
    }),
  );
}
