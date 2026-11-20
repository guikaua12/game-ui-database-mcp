/**
 * Pagination for browse_screens and browse_games: the opaque `nextCursor` and `limit`, plus
 * the result frame both tools share (output schema fields and text summary).
 *
 * The site pages by 50: page 1 from `/?…`, later pages from `queryScreens.php?…&curr=<offset>`
 * with the offset the site itself gave (`var currScreen`). A cursor points at one of those
 * site pages plus a number of its items to skip, so `limit` only trims what is returned and
 * every request is one the site's own "load more" makes (the same URLs, so cache hits).
 *
 * The cursor also carries the page-1 total (later pages have none) and the applied filters
 * as page 1 reported them (later pages have no series menu to name a series from).
 * It is base64url JSON plus a checksum; anything that does not decode and validate is
 * rejected with a tool error (also a cursor from an older format version).
 */
import { createHash } from "node:crypto";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { InvalidArgumentsError } from "../errors.js";
import type { SiteFetcher } from "../site/fetcher.js";
import {
  fetchFirstPage,
  fetchLaterPage,
  listingPageUrl,
  type ListingItems,
  type ListingPage,
  type ListingView,
} from "../site/listing.js";
import { appliedFilterSchema, formatApplied, resolveBrowse, type AppliedFilter, type BrowseArgs } from "./browse-common.js";
import { cachedToolResult, freshnessOutput } from "./result.js";

const id = z.number().int().nonnegative();
const querySchema = z
  .object({
    scrn: id.optional(),
    sort: id.optional(),
    vid: z.boolean().optional(),
    plat: id.optional(),
    series: id.optional(),
    tags: z.array(id).optional(),
    hex: z
      .string()
      .regex(/^[0-9a-z]+(-\d+)*$/i)
      .optional(),
    text: z.string().min(1).optional(),
  })
  .strict();

const cursorSchema = z
  .object({
    v: z.literal(2),
    view: z.enum(["games", "screens"]),
    q: querySchema,
    /** Site offset of the page (0 = page 1 on `/?`, else a `currScreen` value for queryScreens.php). */
    o: z.number().int().nonnegative(),
    /** Items of that page already returned. */
    k: z.number().int().nonnegative(),
    /** Total from page 1. */
    t: z.number().int().nonnegative(),
    a: z.array(appliedFilterSchema),
  })
  .strict();
type CursorState = z.infer<typeof cursorSchema>;

const TOOL: Record<ListingView, string> = { games: "browse_games", screens: "browse_screens" };

export interface BrowsePage<T> {
  total: number;
  items: T[];
  /** 1-based position of the first item in the whole listing. */
  from: number;
  appliedFilters: AppliedFilter[];
  siteUrl: string;
  nextCursor: string | null;
}

/**
 * One call's worth of a listing: page 1 from the filters, or wherever the cursor points.
 * `fetcher` is the tool call's `ctx.fetcher.forCall({ refresh })`, so cache, refresh and stale apply.
 */
export async function fetchBrowsePage<V extends ListingView>(
  ctx: ServerContext,
  fetcher: SiteFetcher,
  args: BrowseArgs,
  view: V,
): Promise<BrowsePage<ListingItems[V]>> {
  let state: Omit<CursorState, "t" | "a">;
  let page: ListingPage<ListingItems[V]>;
  let total: number;
  let applied: AppliedFilter[];
  if (args.cursor !== undefined) {
    const c = decodeCursor(args.cursor, view);
    state = c;
    const q = { ...c.q, view };
    page = c.o === 0 ? await fetchFirstPage(fetcher, q) : await fetchLaterPage(fetcher, q, c.o, c.t);
    total = c.o === 0 ? page.total : c.t;
    applied = c.a;
  } else {
    const resolved = await resolveBrowse(ctx, args, fetcher);
    page = await fetchFirstPage(fetcher, { ...resolved.query, view });
    state = { v: 2, view, q: resolved.query, o: 0, k: 0 };
    total = page.total;
    applied = resolved.applied(page.seriesName);
  }

  const end = args.limit === undefined ? page.items.length : Math.min(page.items.length, state.k + args.limit);
  const items = page.items.slice(state.k, end);
  let next: CursorState | null = null;
  if (end < page.items.length) next = { ...state, k: end, t: total, a: applied };
  else if (page.nextOffset !== null && page.nextOffset > state.o) next = { ...state, o: page.nextOffset, k: 0, t: total, a: applied };

  return {
    total,
    items,
    from: state.o + state.k + 1,
    appliedFilters: applied,
    siteUrl: listingPageUrl({ ...state.q, view }),
    nextCursor: next ? encodeCursor(next) : null,
  };
}

function encodeCursor(state: CursorState): string {
  const body = Buffer.from(JSON.stringify(state), "utf8").toString("base64url");
  return `${body}.${checksum(body)}`;
}

function decodeCursor(cursor: string, view: ListingView): CursorState {
  const [body, sum, ...rest] = cursor.trim().split(".");
  let state: CursorState | undefined;
  if (body && sum && !rest.length && sum === checksum(body)) {
    try {
      const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
      if (parsed.success) state = parsed.data;
    } catch {
      // not JSON: invalid below
    }
  }
  if (!state) {
    throw new InvalidArgumentsError(
      `Invalid cursor: it is not a nextCursor this server returned (malformed or modified). Pass nextCursor ` +
        `exactly as ${TOOL[view]} returned it, or call ${TOOL[view]} without a cursor to start from the first page.`,
    );
  }
  if (state.view !== view) {
    throw new InvalidArgumentsError(
      `This cursor belongs to ${TOOL[state.view]}, not ${TOOL[view]}. Pass it to ${TOOL[state.view]}, ` +
        `or call ${TOOL[view]} without a cursor.`,
    );
  }
  return state;
}

/** A browse tool's output schema: its item schema plus what every listing result has. */
export function browseOutputSchema<I extends z.ZodType>(matching: string, item: I) {
  return {
    total: z.number().int().describe(`${matching} matching the filters.`),
    items: z.array(item).describe("This page of matches (up to 50, or `limit`)."),
    appliedFilters: z.array(appliedFilterSchema),
    nextCursor: z.string().nullable().describe("Pass as `cursor` for the next items; null at the end of the list."),
    siteUrl: z.string().describe("The same listing on gameuidatabase.com."),
    ...freshnessOutput,
  };
}

/** How a browse tool shows its page in the text summary. */
export interface BrowseText<I> {
  /** "games" or "screens". */
  what: string;
  /** One line per item. */
  line(item: I): string;
  /** What to do with the items (shown when there are any). */
  hint: string;
}

/**
 * A browse tool's result: `page` with its items as the tool returns them, as structured
 * content and a text summary (filters, range, site link, one line per item, next cursor).
 * `fetcher` is the call's fetcher, for the stale notice.
 */
export function browseResult<I>(page: BrowsePage<unknown>, items: I[], fetcher: SiteFetcher, text: BrowseText<I>): CallToolResult {
  const result = {
    total: page.total,
    items,
    appliedFilters: page.appliedFilters,
    nextCursor: page.nextCursor,
    siteUrl: page.siteUrl,
  };
  const lines = [
    `Game UI Database ${text.what} (${formatApplied(page.appliedFilters)}): ${page.total} matches` +
      `${formatRange(page.from, items.length)}.`,
    `On the site: ${page.siteUrl}`,
    ...items.map((item) => text.line(item)),
  ];
  if (items.length) lines.push(text.hint);
  lines.push(formatNext(page.nextCursor), "Source: gameuidatabase.com (unofficial MCP).");
  return cachedToolResult(lines.join("\n"), result, fetcher);
}

/** ", showing 51-100" (or "" for no items), for the text summary. */
function formatRange(from: number, count: number): string {
  return count ? `, showing ${from}-${from + count - 1}` : "";
}

/** The cursor line of the text summary: many clients show the model only the text. */
function formatNext(nextCursor: string | null): string {
  return nextCursor ? `More results: call again with cursor "${nextCursor}".` : "End of the list.";
}

function checksum(body: string): string {
  return createHash("sha256").update(`game-ui-database-mcp cursor:${body}`).digest("base64url").slice(0, 10);
}
