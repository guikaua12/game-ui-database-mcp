/**
 * TEMPORARY test-only tools, registered through `createServer({ extraTools })`.
 *
 * No production tool fetches `/uploads/` images or resolves image IDs yet
 * (`view_screenshots` arrives with ticket #4), so:
 *  - `test_fetch_images` exercises the scheduler's image lane and the image cache: it
 *    fetches every URL it is given at once via a per-call `ctx.fetcher.getBinary`
 *    (exactly what a real image tool will do) and reports sizes (+ `stale`);
 *  - `test_lookup_images` reads image IDs back from `ctx.images`, to prove the image
 *    registry survives a restart (test/cache.test.ts).
 *
 * #4: once `view_screenshots` exists, rewrite the tests that use these probes
 * (test/politeness.test.ts "image requests", test/cache.test.ts "images" and "image
 * registry") to call `view_screenshots` instead, then delete this file and the
 * `extraTools` option.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ServerContext } from "../../src/context.js";
import { cachedToolResult, toolResult, withToolErrors } from "../../src/tools/result.js";

export const IMAGE_PROBE_TOOL = "test_fetch_images";
export const IMAGE_LOOKUP_TOOL = "test_lookup_images";

export function registerImageProbeTool(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    IMAGE_PROBE_TOOL,
    {
      description: "Test-only: fetch several site images concurrently.",
      inputSchema: { urls: z.array(z.string()).min(1) },
    },
    withToolErrors(async ({ urls }) => {
      const fetcher = ctx.fetcher.forCall();
      const images = await Promise.all(urls.map((url) => fetcher.getBinary(url)));
      const bytes = images.map((img) => img.body.length);
      return cachedToolResult(`fetched ${images.length} images`, { bytes }, fetcher);
    }),
  );
  server.registerTool(
    IMAGE_LOOKUP_TOOL,
    {
      description: "Test-only: look image IDs up in the image registry.",
      inputSchema: { imageIds: z.array(z.number().int()).min(1) },
    },
    withToolErrors(async ({ imageIds }) => {
      const images = imageIds.map((id) => ctx.images.get(id) ?? null);
      return toolResult(`${images.filter(Boolean).length} known`, { images });
    }),
  );
}
