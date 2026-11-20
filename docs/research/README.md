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

Fixture recording for ticket #2 (2026-11-20, `node:https`, honest UA) found:

- **Hex search answers HTTP 500.** `search.php?t=ff0000` returned `500` twice (deterministic). The body still holds the `HEX CODE` (`index.php?hex=ff0000-1-0&set=1`, label `#ff0000`) and `GROUP` (`hex=1-1-0`, "Red (Neon)") rows, printed *before* the `.search_results_ajax` container, which is then left empty. There is no `N RESULTS` row. The MCP accepts a non-200 search body when it contains search rows.
- **The `N RESULTS` row is not always present.** A query with no matches (`t=qxzjvwk`) returns only the container with `<h4>No games or tags found :(</h4>`.
- **Filter rows carry no dimension.** `pixel` → `index.php?tag=103&set=1`, thumb class `search_filter2`; the dimension must come from the taxonomy.
- **429 at 1.5 s spacing.** The 7th request of a run spaced 1.5 s apart (right after two ~550 KB listing pages) got `429` with **no `Retry-After`** header. The recorder and live tests now space requests 3 s apart.
- **`queryScreens.php` accepts the canonical form** `?set=1&scrn=71&tag=9,15&curr=50` (`set` first, no leading `&`). `/?set=1&scrn=71&tag=9,15` reports `totalimages = '107'`; `curr=100` returns the last 7 items.
- **Game tabs:** every sampled game page (534, 75, 2600) renders `#tab_HUD` visibly and `#tab_video` with `style="display: none"`, revealed by JS when the page has `videoclass` items. All three have HUD content. Game 75 (A Hat in Time) has 43 overview anchors for 37 unique image IDs, so duplicates exist.

The reports' taxonomy for `controls_display` (`taxonomy.json` has 7) is incomplete; `01-network-map.md` §3.3 lists 17 values. Sort has 6 values (0–5), see §3.1.

Bundled taxonomy for ticket #5 (2026-11-20, from the fixtures already recorded; no new requests) found:

- **Controls & display and sort come from listing pages, not the homepage.** The homepage fixture (`/`) has no `tag=80`–`96` links, no `sort=3`–`5` and no `scrn=901`. The listing fixtures (`/?set=0`, `/?set=1&scrn=71&tag=9,15`) have all 17 controls/display tags (labels from their `<span>`s, e.g. 86 is "Switch / Wii U", 83 "Free Pointer", 96 "CRT & Letterbox") and a sort dropdown labelled 1 "Recently Added", 3 "Z-A", 2 "Release Date (Newest)", 4 "Release Date (Oldest)", 5 "Meta Score". Sort 0 has no link (it is the default order, A-Z). A homepage-based taxonomy refresh must overlay the bundled snapshot rather than replace it.
- **`scrn=901` is "Main Menus".** It is linked only from the listing pages' mobile screen-type bar (`a.platbar_screentype`), next to 1 "Title Screens", 904 "HUDs", 21 "Settings", 905, 906 and 903. It is not in `taxonomy.json`; the bundled taxonomy adds it under "Screen Categories".
- **"All Transitions" (`tag=X`) is left out** of the bundled taxonomy: it is a broken link, not a value.
