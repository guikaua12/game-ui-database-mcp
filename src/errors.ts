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

/**
 * The site kept answering 429/503 after the scheduler's retries, or asked for a
 * longer wait (Retry-After) than a tool call can afford.
 */
export class RateLimitedError extends ToolFacingError {
  constructor(
    readonly url: string,
    readonly status: number,
    readonly attempts: number,
    /** The site's requested wait, when it was too long to honour. */
    readonly retryAfterMs?: number,
  ) {
    const why =
      retryAfterMs !== undefined
        ? `it asked to wait ${Math.ceil(retryAfterMs / 1000)} s before retrying`
        : `still refused after ${attempts} attempts with backoff`;
    super(
      `gameuidatabase.com is rate-limiting this client (HTTP ${status}) for ${url}: ${why}. ` +
        `Please slow down and try again in a minute or two.`,
    );
  }
}

/** No game with this ID on the site (the site redirects unknown IDs to its homepage). */
export class UnknownGameError extends ToolFacingError {
  constructor(
    readonly gameId: number,
    readonly url: string,
  ) {
    super(
      `There is no game with ID ${gameId} on gameuidatabase.com (${url} redirects to the homepage). ` +
        `Game IDs are sparse; use the search tool to find a game's ID by name.`,
    );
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

/**
 * The site has no image with this ID (its inspector page breaks off before any data).
 * Not to be confused with an image ID this server has not seen yet.
 */
export class ImageNotOnSiteError extends ToolFacingError {
  constructor(
    readonly imageId: number,
    readonly url: string,
  ) {
    super(
      `There is no image with ID ${imageId} on gameuidatabase.com (${url} returned no screen data). ` +
        `Take image IDs from get_game (or the browse tools), e.g. the imageId of a screen in a game's sections.`,
    );
  }
}

/** The tool's arguments are invalid in a way its input schema cannot express. */
export class InvalidArgumentsError extends ToolFacingError {}

/** Image IDs this server has never seen: image URLs cannot be derived from an ID. */
export class UnknownImageError extends ToolFacingError {
  constructor(readonly imageIds: number[]) {
    const ids = imageIds.join(", ");
    super(
      `Unknown image ID${imageIds.length > 1 ? "s" : ""} ${ids}: this server has not seen ` +
        `${imageIds.length > 1 ? "them" : "it"} yet. Image IDs are learned from results, so browse screens or ` +
        `call get_game first (for the game the image belongs to), then try again; or pass the image's ` +
        `https://www.gameuidatabase.com/uploads/ URL instead.`,
    );
  }
}
