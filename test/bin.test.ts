import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

describe("built binary", () => {
  beforeAll(() => {
    execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.build.json"], {
      cwd: ROOT,
      stdio: "pipe",
    });
  }, 120_000);

  it("starts a stdio MCP server that lists the search tool", async () => {
    const client = new Client({ name: "bin-test", version: "0.0.0" });
    // Only lists tools: no tool call, so the child never contacts the site.
    await client.connect(
      new StdioClientTransport({ command: process.execPath, args: ["dist/cli.js"], cwd: ROOT, stderr: "pipe" }),
    );
    try {
      expect(client.getServerVersion()?.name).toBe("game-ui-database-mcp");
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["search", "list_filters"]));
    } finally {
      await client.close();
    }
  }, 30_000);
});
