# game-ui-database-mcp

An **unofficial** [MCP](https://modelcontextprotocol.io/) server for [Game UI Database](https://www.gameuidatabase.com/).

Game UI Database was created and is run by **Edd Coates**. In my opinion, it's the best online collection of game interface screenshots. I've tried interfaceingame.com and opengame.io, but both have limited collections and cover relatively few games.

Game UI Database features around 2,000 games and 80,000 screenshots and videos, tagged by screen type, genre, theme, art style, UI style, colour, and even the text within each screenshot.

All content belongs to Game UI Database and its contributors. This project is independent of Game UI Database and is neither maintained nor supported by Edd. Please report any issues [here](https://github.com/guikaua12/game-ui-database-mcp/issues) instead of contacting the site directly.

## What it does

The server gives an AI agent what the website gives an anonymous visitor, as MCP tools:

- live search for games, series, screen types, filters and colours
- browsing screens and games with every filter the site has
- a game's full page: metadata, every screen by section, HUD-element crops and menu-flow videos
- per-screenshot inspector data: palette, colour harmony, visual tags, screen types and on-screen text
- the screenshots themselves, returned as images the model can look at

Every result links back to gameuidatabase.com. It is a local stdio server and reads the site's public pages. There is no API, so it is affected by changes to the site's markup.

## Please respect the site

- **Reference only.** Use it to look at game UI for inspiration and research while you design. Do not use the site's content for AI training, datasets or AI asset generation. The site's footer prohibits use for AI asset generation and machine learning.
- **Don't crawl.** Ask for what the task needs. The server spaces its requests and caches everything, but it cannot tell a design question from a scraping job.
- **Cite the source.** Keep the gameuidatabase.com links when you share what you found.

## Setup

Requires **Node.js 18 or later**. The package is run with `npx`.

### Claude Code

```sh
claude mcp add game-ui-database -- npx -y game-ui-database-mcp
```

Add `--scope user` to make it available in every project. To set an [environment variable](#configuration), put `-e` after the server name:

```sh
claude mcp add game-ui-database -e GAMEUI_CACHE_MAX_MB=200 -- npx -y game-ui-database-mcp
```

### Claude Desktop

Edit `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/`, Windows: `%APPDATA%\Claude\`, Linux: `~/.config/Claude/`) and restart Claude Desktop:

```json
{
  "mcpServers": {
    "game-ui-database": {
      "command": "npx",
      "args": ["-y", "game-ui-database-mcp"]
    }
  }
}
```

### Cursor

Add to `.cursor/mcp.json` in your project, or to `~/.cursor/mcp.json` for every project:

```json
{
  "mcpServers": {
    "game-ui-database": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "game-ui-database-mcp"]
    }
  }
}
```

### VS Code

Add to `.mcp.json` at the root of your workspace (or run **MCP: Add Server** from the Command Palette):

```json
{
  "mcpServers": {
    "game-ui-database": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "game-ui-database-mcp"]
    }
  }
}
```

Older setups that use `.vscode/mcp.json` take the same server entry under a `"servers"` key instead of `"mcpServers"`.

Environment variables go in an `"env": { ... }` object next to `"args"` in any of the JSON snippets.

### Running from source

To run a checkout instead of the npm package, for example to try a change:

```sh
git clone https://github.com/guikaua12/game-ui-database-mcp.git
cd game-ui-database-mcp
npm ci
npm run build
```

Then use `node` as the command and the absolute path of `dist/cli.js` as the only argument, e.g. `"command": "node", "args": ["/path/to/game-ui-database-mcp/dist/cli.js"]`, or `claude mcp add game-ui-database -- node /path/to/game-ui-database-mcp/dist/cli.js`.

## Tools

Every tool returns a short text summary for the model plus structured JSON (`structuredContent`). Filters accept names or site IDs. Names are matched case-insensitively and tolerate small differences ("roguelike", "Rogue-like"). An ambiguous name returns an error listing the candidates with their IDs.

| Tool | What it returns |
|---|---|
| `search` | Games (with year, logo and YouTube link), series, screen types, filter values and colours matching a query, plus how many screenshots contain the query as on-screen text. |
| `browse_screens` | Screens matching filters: total, up to 50 per call (image ID, game, thumbnail and full image URLs, size, video flag and MP4, permalink), the filters as applied, and a cursor for the next page. |
| `browse_games` | Games with screens matching the same filters: total, up to 50 per call (ID, name, logo, URL), the filters as applied, and a cursor. |
| `get_game` | A game's page: name, year, platform, series, contributor, tags by dimension, related titles, YouTube footage, header image; every screen by section with its screen types; HUD-element crops by HUD category; menu-flow and animation videos. |
| `get_screenshot_details` | One screen's inspector data: palette, colour harmony, visual-property tags, screen types with descriptions, and the on-screen text (OCR). |
| `view_screenshots` | The screenshots as images (JPEG), each labelled with its game, screen types and permalink. |
| `list_filters` | The taxonomy: filter dimensions and their values with site IDs. It can also show how names resolve. |

### Examples

```jsonc
// search: find a game, then use its ID
{ "query": "Hades" }
// also: a category ("inventory"), a filter ("pixel"), a colour ("#3fa9f5")

// browse_screens: one screen type, tags combined with AND
{ "screenType": "Inventory: Browse", "tags": ["RPG", "Action"], "limit": 10 }

// browse_screens: by colour (the site's hue and shade for this hex code)
{ "colour": { "hex": "#840401" } }

// browse_games: a series, newest first
{ "series": "Hades", "sort": "Release Date (Newest)" }

// get_game: everything, or only part of the page
{ "gameId": 534 }
{ "gameId": 534, "include": ["overview"] }

// get_screenshot_details
{ "imageId": 19649 }

// view_screenshots: image IDs from get_game or browse_screens
{ "images": [19649, 19650] }
{ "images": [19649], "size": "full" }

// list_filters
{}                                   // every dimension with its value count
{ "dimension": "screen_type" }       // one dimension (screen types as a tree)
{ "query": "inventory" }             // values matching a name
{ "resolve": { "screenType": "Pause", "tags": ["roguelike"] } }
```

### Good to know

**Browsing (`browse_screens`, `browse_games`)**

- **One screen type per query.** The site filters by a single screen type, so passing several is an error. Groups such as `904` "All Gameplay & HUDs" cover a whole category.
- **Tags are combined with AND.** `tags` accepts any tag dimension: genre, theme, game aesthetic, camera, age rating, controls & display, UI style, UI elements, patterns, materials, video animations.
- `platform` and `series` take one value each. A series name is looked up with the site's search.
- **Colour** takes either a hue (with an optional shade) or a hex code, and optionally `accentOnly: true`.
  - A hue without a shade uses shade 1 ("Neon"), like the site's own hue links. It does not mean every shade of that hue.
  - A hex code is converted to the site's hue and shade.
  - With `exact: true`, a hex code instead runs the site's "Search for #hex", which matches that colour and close variants.
- `text` filters by the text inside the screenshots (OCR), e.g. `"Respawn"`.
- `videosFirst` puts videos first; it does not limit the listing to videos.
- **Paging.** Each call returns up to 50 items; `limit` (1–50) returns fewer. Pass `nextCursor` back as `cursor` for the next items. A cursor carries the whole query, so the filter arguments are ignored when it is given.
- `appliedFilters` shows how each filter was resolved, and `siteUrl` opens the same listing on the site.
- `browse_games` shows a year only when sorting by release date (the site shows it only then).

**`get_game`**

- **No game logo.** The game page has none, so `get_game` returns `headerImageUrl` (the page's hero screenshot). Logos come from `search` and `browse_games`.
- **`include` controls cost.** It defaults to `["overview", "hud", "videos"]`. Each tab costs one extra request; `["overview"]` makes a single request.
- **Duplicate screens appear once.** A screen shown in several sections is returned once, in its first section, with all its sections and screen types. Later appearances are listed under `repeats`.
- HUD items point at the full screenshot (`imageId`). `cropUrl` is the HUD-element crop; `cropped: false` means the site shows the whole screenshot there instead. A game without HUD content returns `hud: []`.
- Videos come with their MP4, a poster frame, and timestamped transitions and animations (`moments`).

**`get_screenshot_details`**

- **Percentages are the site's.** `percent` is the share the site gives each swatch. The swatches need not add up to 100 (often far less), and the values are not rescaled.
- Neutral colours can have no name.
- **Videos have less data.** A video has visual tags and screen types (with a frame still each) but no palette, harmony or text.
- `gameId`, `gameName` and `permalink` are filled in once this server has seen the image in `get_game` or a listing.

**`view_screenshots`**

- **Sizes and limits.** Thumbnails are 500×281 and cheap, up to 8 per call (the default). Full size is 1920×1080, up to 3 per call. Images are the site's own files and are never resized.
- **URLs.** `size` also applies to the URL of an image this server has seen (its thumbnail or full-size file, written with or without the site's double slash or a query string). Any other `/uploads/` URL is fetched as it is (single slashes, no query string) and counts towards the 3 full-size images unless it is a `_thumb` thumbnail, a HUD crop (`/uploads/uxthumbs/`) or a logo (`/uploads/logo/`).
- **Image IDs must be known.** An image's URL cannot be derived from its ID, so an ID works only after this server has seen it in `get_game` or `browse_screens`. That memory persists in the cache directory. Otherwise, pass the image's `https://www.gameuidatabase.com/uploads/…` URL (e.g. a HUD `cropUrl`); no other URLs are accepted.
- A video shows its poster frame, and the label gives the MP4 link.

**Freshness**

- `refresh: true` (on `search`, the browse tools, `get_game` and `get_screenshot_details`) skips the cache and asks the site again.
- **Stale data is marked.** A result marked `stale: true` (with `fetchedAt`) came from an expired cache entry because the site could not answer.

## Configuration

All settings are optional environment variables.

| Variable | Default | Effect |
|---|---|---|
| `GAMEUI_CACHE_DIR` | the OS cache directory: `%LOCALAPPDATA%\game-ui-database-mcp\Cache` (Windows), `~/Library/Caches/game-ui-database-mcp` (macOS), `$XDG_CACHE_HOME/game-ui-database-mcp` or `~/.cache/game-ui-database-mcp` (Linux) | Where the cache lives. |
| `GAMEUI_CACHE_MAX_MB` | `500` | Size cap of the cache. The least recently used entries are removed first. |
| `GAMEUI_CACHE` | on | `off` (or `0`, `false`, `no`, `disabled`) writes nothing to disk. Image IDs are then remembered only while the server runs. |
| `GAMEUI_USER_AGENT` | `game-ui-database-mcp/<version> (+https://github.com/guikaua12/game-ui-database-mcp)` | The User-Agent sent to the site. Only change it if the site's rules require it, and keep it honest: don't impersonate a browser. |

## Politeness and caching

The server is built to cost the site as little as possible:

- **Honest identity.** It identifies itself with the User-Agent above, so the site owner can see and manage its traffic.
- **Page spacing.** Page requests go one at a time, with 3 seconds between the end of one and the start of the next. The site rate-limits clients that are much faster. Images (`/uploads/`) skip the spacing, at most 6 at once.
- **Backing off.** An HTTP 429 or 503 is retried up to 3 times, honouring `Retry-After`, otherwise after 5, 10 and 20 seconds. After that the tool reports that it is rate-limited.
- **No challenge evasion.** A Cloudflare challenge is never retried or bypassed (see [Troubleshooting](#troubleshooting)).
- **Disk cache.** Everything is cached on disk, so repeat questions cost the site nothing:

  | Data | Kept for |
  |---|---|
  | Game pages and their HUD and video tabs | 7 days |
  | Filter taxonomy | 7 days |
  | Search results, listings and inspector data | 24 hours |
  | Images | 30 days |

- **Stale fallback.** When an entry has expired and the site fails (network error, 5xx, rate-limiting or a challenge), the expired copy is served and marked stale. `refresh: true` never falls back to stale data.
- **Bundled taxonomy.** The filter taxonomy ships with the package and is refreshed from the site's homepage menus at most once a week. If that refresh fails, the bundled copy is used.

## Troubleshooting

**"gameuidatabase.com blocked this client (Cloudflare challenge)"**
The site's protection refused the request. This is not an empty result. The server does not solve or evade challenges.
- Wait and try again later. Expired cached data is still served, marked stale.
- If you set `GAMEUI_USER_AGENT`, unset it to go back to the default.
- If the block persists, please [open an issue](https://github.com/guikaua12/game-ui-database-mcp/issues).

**"gameuidatabase.com is rate-limiting this client"**
The site still answered 429 or 503 after the retries. Wait a minute or two and ask for less at once. Several MCP clients running the server at the same time each keep their own spacing.

**"Unknown image ID … this server has not seen it yet"**
Call `get_game` for the image's game, or `browse_screens`, first. Alternatively, pass the image's `/uploads/` URL.

**"Could not read the response … may have changed its markup"**
The site's HTML changed and the parser needs an update. Please [report it](https://github.com/guikaua12/game-ui-database-mcp/issues) with the URL from the message.

## Contributing

Development needs **Node.js 22.12 or later** (Vitest 5 supports `^22.12 || ^24 || >=26`), even though the published server runs on Node 18+.

```sh
npm ci
npm test            # offline: recorded site responses, never contacts the site
npm run build
npm run test:pack   # builds, starts dist/cli.js, packs the tarball, installs it, lists the tools through npx (npm registry only)
```

- `npm run test:live` runs a small smoke test against the real site. Use it sparingly.
- `npm run fixtures:record -- "<url>"` records a missing site response (3 s spacing, skips existing files).
- `npm run taxonomy:regenerate` refreshes the bundled taxonomy snapshot.

Tests drive the tools through an MCP client with a fake site; see `test/support/harness.ts`. Notes on how the site works are in `docs/research/`.

## Credits and licence

All screenshots, videos, tags and data belong to [Game UI Database](https://www.gameuidatabase.com/), created by Edd Coates, and its contributors. This server only links to and relays them for reference.

The code is [MIT](LICENSE) licensed.
