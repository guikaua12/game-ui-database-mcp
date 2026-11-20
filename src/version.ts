import { readFileSync } from "node:fs";

// src/version.ts and dist/version.js both sit one level below the package root.
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  version: string;
};

export const VERSION: string = pkg.version;
export const REPO_URL = "https://github.com/guikaua12/game-ui-database-mcp";
export const ISSUES_URL = `${REPO_URL}/issues`;
export const DEFAULT_USER_AGENT = `game-ui-database-mcp/${VERSION} (+${REPO_URL})`;
