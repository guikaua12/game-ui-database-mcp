import { ISSUES_URL } from "./version.js";

/**
 * Typed errors. Every error a tool can raise on purpose extends `ToolFacingError`,
 * whose message is written for the model (actionable, names the URL involved).
 * `toToolError` in tools/result.ts turns them into MCP `isError` results.
 */
export class ToolFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** The site's markup no longer matches what the parser expects. */
export class ParseError extends ToolFacingError {
  constructor(
    readonly url: string,
    readonly detail: string,
  ) {
    super(
      `Could not read the response from ${url}: ${detail}. ` +
        `gameuidatabase.com may have changed its markup; please report it at ${ISSUES_URL}.`,
    );
  }
}

/** Cloudflare (or the site) refused this client. Never retried. */
export class SiteBlockedError extends ToolFacingError {
  constructor(readonly url: string) {
    super(
      `gameuidatabase.com blocked this client (Cloudflare challenge) for ${url}. ` +
        `This is not an empty result. The MCP does not bypass challenges; try again later, ` +
        `or report it at ${ISSUES_URL}.`,
    );
  }
}

/** The site answered with an unexpected HTTP status. */
export class SiteHttpError extends ToolFacingError {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`gameuidatabase.com answered HTTP ${status} for ${url}.`);
  }
}

/** The request never got an HTTP answer (DNS, reset, timeout, ...). */
export class NetworkError extends ToolFacingError {
  constructor(
    readonly url: string,
    readonly code: string,
  ) {
    super(`Could not reach gameuidatabase.com (${code}) for ${url}.`);
  }
}

/** A filter value offered to the model in an ambiguity or unknown-name error. */
export interface FilterCandidate {
  dimension: string;
  id: number;
  name: string;
  /** Menu path ending with the name, e.g. ["Stats and Resources", ..., "Inventory", "Browse"]. */
  path: string[];
}

/** How a candidate is printed; passing this text back as a filter resolves to that value. */
export function formatFilterCandidate(c: FilterCandidate): string {
  return `${c.path.join(" › ")} (${c.dimension} ${c.id})`;
}

/** A filter name matches several values equally well. */
export class AmbiguousFilterError extends ToolFacingError {
  constructor(
    readonly input: string,
    readonly what: string,
    readonly candidates: FilterCandidate[],
  ) {
    super(
      `"${input}" is ambiguous: it matches ${candidates.length} values (${what}):\n` +
        candidates.map((c) => `- ${formatFilterCandidate(c)}`).join("\n") +
        `\nPass the ID of the one you mean (e.g. ${candidates[0]?.id}) or its full name as listed.`,
    );
  }
}

/** No filter value matches a name. */
export class UnknownFilterError extends ToolFacingError {
  constructor(
    readonly input: string,
    readonly what: string,
    readonly suggestions: FilterCandidate[],
  ) {
    super(
      `No ${what} matches "${input}".` +
        (suggestions.length
          ? ` Did you mean:\n${suggestions.map((c) => `- ${formatFilterCandidate(c)}`).join("\n")}\n`
          : " ") +
        `Use list_filters (with a query) to see the available values.`,
    );
  }
}
