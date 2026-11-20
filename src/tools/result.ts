import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ToolFacingError } from "../errors.js";
import { ISSUES_URL } from "../version.js";

/** Successful tool result: compact text for the model + structuredContent. */
export function toolResult(text: string, structuredContent: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text }], structuredContent };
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
