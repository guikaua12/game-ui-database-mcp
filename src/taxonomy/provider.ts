/**
 * Where the taxonomy comes from. Tools ask `ctx.taxonomy.get()` and never import a
 * snapshot directly, so the live homepage refresh (#13) can swap in a provider that
 * parses the site and falls back to the bundled snapshot.
 */
import { BUNDLED_SNAPSHOT } from "./snapshot.js";
import { Taxonomy } from "./taxonomy.js";

export interface TaxonomyProvider {
  get(): Promise<Taxonomy>;
}

let bundled: Taxonomy | undefined;

/** The taxonomy shipped with the package. */
export function bundledTaxonomy(): Taxonomy {
  return (bundled ??= Taxonomy.fromSnapshot(BUNDLED_SNAPSHOT));
}

export function bundledTaxonomyProvider(): TaxonomyProvider {
  return { get: async () => bundledTaxonomy() };
}
