import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { ToolFacingError } from "../errors.js";
import type { SiteFetcher } from "../site/fetcher.js";
import { ISSUES_URL } from "../version.js";

/** Successful tool result: compact text for the model + structuredContent. */
export function toolResult(text: string, structuredContent: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text }], structuredContent };
}

/** Output-schema fields of every cache-backed tool (spread into its `outputSchema`). */
export const freshnessOutput = {
  stale: z
    .literal(true)
    .optional()
    .describe("Present when the site could not be reached and this is older cached data."),
  fetchedAt: z.string().optional().describe("Stale results only: when the cached data was fetched (ISO 8601)."),
};

/**
 * `toolResult` for a cache-backed tool: pass the per-call fetcher (`ctx.fetcher.forCall`)
 * the data came through. If it served stale data, the result says so (`stale: true`,
 * `fetchedAt`) in both the structured content and the text.
 */
export function cachedToolResult(
  text: string,
  structuredContent: Record<string, unknown>,
  fetcher: SiteFetcher,
): CallToolResult {
  const stale = staleNotice(fetcher);
  if (!stale) return toolResult(text, structuredContent);
  return toolResult(`${text}\n\n${stale.note}`, { ...structuredContent, ...stale.fields });
}

/**
 * For tools that build their own result (e.g. image content): what to add when the
 * per-call fetcher served stale data, else `undefined`.
 */
export function staleNotice(
  fetcher: SiteFetcher,
): { note: string; fields: { stale: true; fetchedAt: string } } | undefined {
  const stale = fetcher.stale;
  if (!stale) return undefined;
  const fetchedAt = new Date(stale.fetchedAt).toISOString();
  const note =
    `Note: STALE data. gameuidatabase.com could not answer just now (${stale.reason}), ` +
    `so this is the cached copy fetched at ${fetchedAt}.`;
  return { note, fields: { stale: true, fetchedAt } };
}

/** The one mapping from thrown errors to MCP `isError` results. */
export function toToolError(err: unknown): CallToolResult {
  const message =
    err instanceof ToolFacingError
      ? err.message
      : `Unexpected error: ${err instanceof Error ? err.message : String(err)}. Please report it at ${ISSUES_URL}.`;
  return { isError: true, content: [{ type: "text", text: message }] };
}

/** Wrap a tool handler so every failure becomes an `isError` result. */
export function withToolErrors<A>(handler: (args: A) => Promise<CallToolResult>): (args: A) => Promise<CallToolResult> {
  return async (args) => {
    try {
      return await handler(args);
    } catch (err) {
      return toToolError(err);
    }
  };
}
