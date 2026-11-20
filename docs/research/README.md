# Site research (2026-11-20)

Reverse-engineering notes on gameuidatabase.com, produced by three research agents before any code was written.

| File | Contents |
|---|---|
| `01-network-map.md` | Every endpoint, parameter, pagination, filter semantics, anti-bot behaviour (browser-driven capture) |
| `02-taxonomy.md` | How the filter taxonomy was extracted and its quirks |
| `03-games-and-images.md` | Game page metadata, screenshot listing markup, image/video URL patterns, scale |
| `taxonomy.json` | Filter dimensions → values with site IDs (snapshot; seeds the bundled taxonomy) |
| `taxonomy_meta.json` | URL parameter and scope per dimension, `hex` format |

## Superseded findings

The reports say a **Chrome User-Agent is required**. Later verification showed the real constraint is the **HTTP client**, not the UA:

- Node's built-in `fetch` (undici) gets a Cloudflare `403 cf-mitigated: challenge` on every HTML endpoint with **any** UA, Chrome included.
- `node:https` (and Windows curl) with the honest UA `game-ui-database-mcp/0.1` gets `200` on `gameData.php`, `search.php` and listings (`/?set=1&scrn=7`).
- `/index.php?...` is always challenged; `/?...` is not.

The reports' taxonomy for `controls_display` (`taxonomy.json` has 7) is incomplete; `01-network-map.md` §3.3 lists 17 values. Sort has 6 values (0–5), see §3.1.
