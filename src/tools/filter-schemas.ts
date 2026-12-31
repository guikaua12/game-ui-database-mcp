import { z } from "zod";

/** A filter value as the tools take it: a name (resolved through the taxonomy) or a site ID. */
export const nameOrId = z.union([z.string().trim().min(1), z.number().int().nonnegative()]);
