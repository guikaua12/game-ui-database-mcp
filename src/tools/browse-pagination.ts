/**
 * Pagination for browse_screens and browse_games: the opaque `nextCursor` and `limit`.
 *
 * The site pages by 50: page 1 from `/?…`, later pages from `queryScreens.php?…&curr=<offset>`
 * with the offset the site itself gave (`var currScreen`). A cursor points at one of those
 * site pages plus a number of its items to skip, so `limit` only trims what is returned and
 * every request is one the site's own "load more" makes (the same URLs, so cache hits).
 *
 * The cursor also carries the page-1 total (later pages have none) and the applied filters
 * as page 1 reported them (later pages have no series menu to name a series from).
 * It is base64url JSON plus a checksum; anything that does not decode and validate is
 * rejected with a tool error.
 */
import { createHash } from "node:crypto";
import type { HTMLElement } from "node-html-parser";
import { z } from "zod";
import type { ServerContext } from "../context.js";
import { InvalidArgumentsError } from "../errors.js";
import type { SiteFetcher } from "../site/fetcher.js";
import { fetchLaterPage, listingPageUrl, type ListingPage, type ListingQuery } from "../site/listing.js";
import { appliedFilterSchema, resolveBrowse, type AppliedFilter, type BrowseArgs } from "./browse-common.js";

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
    v: z.literal(1),
    set: z.union([z.literal(0), z.literal(1)]),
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

const TOOL = { 0: "browse_games", 1: "browse_screens" } as const;

export interface BrowsePage<T> {
  total: number;
  items: T[];
  /** 1-based position of the first item in the whole listing. */
  from: number;
  appliedFilters: AppliedFilter[];
  siteUrl: string;
  nextCursor: string | null;
}

export interface ListingKind<T> {
  set: 0 | 1;
  fetchFirst(fetcher: SiteFetcher, q: Omit<ListingQuery, "set">): Promise<ListingPage<T>>;
  parseItems(root: HTMLElement, url: string): T[];
}

/**
 * One call's worth of a listing: page 1 from the filters, or wherever the cursor points.
 * `fetcher` is the tool call's `ctx.fetcher.forCall({ refresh })`, so cache, refresh and stale apply.
 */
export async function fetchBrowsePage<T>(
  ctx: ServerContext,
  fetcher: SiteFetcher,
  args: BrowseArgs,
  kind: ListingKind<T>,
): Promise<BrowsePage<T>> {
  let state: Omit<CursorState, "t" | "a">;
  let page: ListingPage<T>;
  let total: number;
  let applied: AppliedFilter[];
  if (args.cursor !== undefined) {
    const c = decodeCursor(args.cursor, kind.set);
    state = c;
    page =
      c.o === 0
        ? await kind.fetchFirst(fetcher, c.q)
        : await fetchLaterPage(fetcher, { ...c.q, set: kind.set }, c.o, c.t, kind.parseItems);
    total = c.o === 0 ? page.total : c.t;
    applied = c.a;
  } else {
    const resolved = await resolveBrowse(ctx, args, fetcher);
    page = await kind.fetchFirst(fetcher, resolved.query);
    state = { v: 1, set: kind.set, q: resolved.query, o: 0, k: 0 };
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
    siteUrl: listingPageUrl({ ...state.q, set: kind.set }),
    nextCursor: next ? encodeCursor(next) : null,
  };
}

function encodeCursor(state: CursorState): string {
  const body = Buffer.from(JSON.stringify(state), "utf8").toString("base64url");
  return `${body}.${checksum(body)}`;
}

function decodeCursor(cursor: string, set: 0 | 1): CursorState {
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
        `exactly as ${TOOL[set]} returned it, or call ${TOOL[set]} without a cursor to start from the first page.`,
    );
  }
  if (state.set !== set) {
    throw new InvalidArgumentsError(
      `This cursor belongs to ${TOOL[state.set]}, not ${TOOL[set]}. Pass it to ${TOOL[state.set]}, ` +
        `or call ${TOOL[set]} without a cursor.`,
    );
  }
  return state;
}

/** ", showing 51-100" (or "" for no items), for the text summary. */
export function formatRange(from: number, count: number): string {
  return count ? `, showing ${from}-${from + count - 1}` : "";
}

/** The cursor line of the text summary: many clients show the model only the text. */
export function formatNext(nextCursor: string | null): string {
  return nextCursor ? `More results: call again with cursor "${nextCursor}".` : "End of the list.";
}

function checksum(body: string): string {
  return createHash("sha256").update(`game-ui-database-mcp cursor:${body}`).digest("base64url").slice(0, 10);
}
