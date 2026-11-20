/**
 * Packaging check (`npm run test:pack`, not part of `npm test`): that the built binary in the
 * repo starts a working stdio server, what `npm pack` puts in the tarball, and that the
 * tarball, installed into an empty project, runs through `npx` and serves all 7 tools to an
 * MCP client.
 *
 * It talks to the npm registry (to install the tarball's dependencies) but never to
 * gameuidatabase.com: the client only lists tools, and listing tools makes no site request.
 *
 * `PACK_TEST_NODE=<path to a node binary>` also starts the installed server with that Node
 * (e.g. an older release, to check `engines`). npx itself always runs on the current Node.
 */
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const PACKAGE = "game-ui-database-mcp";

const TOOLS = [
  "browse_games",
  "browse_screens",
  "get_game",
  "get_screenshot_details",
  "list_filters",
  "search",
  "view_screenshots",
];

/** npm's own CLI script, run with this Node (no shell, works the same on Windows). */
const NPM_CLI = (() => {
  const fromNpm = process.env.npm_execpath;
  if (fromNpm && /npm-cli\.js$/.test(fromNpm)) return fromNpm;
  return path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "npm", "bin", "npm-cli.js");
})();
const NPX_CLI = path.join(path.dirname(NPM_CLI), "npx-cli.js");

function npm(args: string[], cwd: string): string {
  return execFileSync(process.execPath, [NPM_CLI, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/** Every file under `dir`, relative and with forward slashes. */
function listFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/"));
}

/** test/pack/smoke.mjs run inside the installed project: every tool once, offline (fixtures). */
function runSmoke(node: string, project: string): string {
  fs.copyFileSync(path.join(ROOT, "test", "pack", "smoke.mjs"), path.join(project, "smoke.mjs"));
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "gameui-pack-cache-"));
  try {
    return execFileSync(node, ["smoke.mjs", path.join(ROOT, "test", "fixtures", "site"), cacheDir], {
      cwd: project,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string };
    throw new Error(`smoke.mjs failed on ${node}:
${e.stdout ?? ""}${e.stderr ?? ""}`);
  } finally {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
}

async function listToolsOver(transport: StdioClientTransport) {
  const client = new Client({ name: "pack-test", version: "0.0.0" });
  await client.connect(transport);
  try {
    return {
      server: client.getServerVersion(),
      tools: (await client.listTools()).tools.map((t) => t.name).sort(),
    };
  } finally {
    await client.close();
  }
}

describe("npm package", () => {
  let work: string;
  let tarball: string;
  let packedFiles: string[];
  let project: string;

  beforeAll(() => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), "gameui-pack-"));
    // `npm pack` runs the prepack script (clean build) first.
    const [info] = JSON.parse(npm(["pack", "--json", "--pack-destination", work], ROOT)) as {
      filename: string;
      files: { path: string }[];
    }[];
    tarball = path.join(work, info!.filename);
    packedFiles = info!.files.map((f) => f.path).sort();

    project = path.join(work, "project");
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, "package.json"), JSON.stringify({ name: "pack-test", private: true }));
    npm(["install", tarball, "--no-audit", "--no-fund", "--ignore-scripts", "--loglevel=error"], project);
  }, 300_000);

  afterAll(() => {
    if (work) fs.rmSync(work, { recursive: true, force: true });
  });

  it("built binary: dist/cli.js starts a stdio MCP server that lists all 7 tools", async () => {
    // `npm pack` in beforeAll ran the prepack script: a clean build into the repo's dist/.
    const { server, tools } = await listToolsOver(
      new StdioClientTransport({
        command: process.execPath,
        args: ["dist/cli.js"],
        cwd: ROOT,
        env: { ...(process.env as Record<string, string>), GAMEUI_CACHE: "off" },
        stderr: "pipe",
      }),
    );
    expect(server?.name).toBe(PACKAGE);
    expect(tools).toEqual(TOOLS);
  }, 30_000);

  it("contains only the built server (one .js per source file, bundled taxonomy included), README, LICENSE and package.json", () => {
    const sources = listFiles(path.join(ROOT, "src"))
      .filter((f) => f.endsWith(".ts"))
      .map((f) => `dist/${f.replace(/\.ts$/, ".js")}`);
    expect(packedFiles).toEqual(["LICENSE", "README.md", ...sources, "package.json"].sort());
    expect(packedFiles).toContain("dist/cli.js");
    expect(packedFiles).toContain("dist/taxonomy/snapshot.js");
  });

  it("installs from the tarball and runs through npx: an MCP client lists all 7 tools", async () => {
    const { server, tools } = await listToolsOver(
      new StdioClientTransport({
        command: process.execPath,
        args: [NPX_CLI, "--no-install", PACKAGE],
        cwd: project,
        env: { ...(process.env as Record<string, string>), GAMEUI_CACHE: "off" },
        stderr: "pipe",
      }),
    );
    expect(server?.name).toBe(PACKAGE);
    expect(tools).toEqual(TOOLS);
  }, 60_000);

  it("the installed package answers every tool offline (README examples, recorded fixtures)", () => {
    const output = runSmoke(process.execPath, project);
    console.log(output);
    expect(output).toMatch(/: 8\/8 calls ok/);
  }, 60_000);

  it.runIf(process.env.PACK_TEST_NODE)("runs on PACK_TEST_NODE: lists all 7 tools and answers every tool offline", async () => {
    const node = process.env.PACK_TEST_NODE!;
    const version = execFileSync(node, ["--version"], { encoding: "utf8" }).trim();
    const { tools } = await listToolsOver(
      new StdioClientTransport({
        command: node,
        args: [path.join(project, "node_modules", PACKAGE, "dist", "cli.js")],
        cwd: project,
        env: { ...(process.env as Record<string, string>), GAMEUI_CACHE: "off" },
        stderr: "pipe",
      }),
    );
    expect(tools, `on Node ${version}`).toEqual(TOOLS);
    expect(runSmoke(node, project)).toContain(`node ${version}: 8/8 calls ok`);
  }, 60_000);
});
