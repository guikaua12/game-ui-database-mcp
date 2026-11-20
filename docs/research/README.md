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

Ticket #3 (`get_game` overview, 2026-11-20) found:

- **A nonexistent game ID answers `302 Location: index.php`** (`gameData.php?id=999999`), with an empty-title page body, not a 404. `get_game` maps a 3xx (or 404) to an "unknown game" tool error and never follows the redirect (`/index.php` is always challenged).
- **The game page carries no logo for the game itself.** `uploads/logo/…` URLs on a game page belong to the RELATED TITLES cards only; `og:image` is the site-wide `metaimg.jpg`. `get_game` therefore has no `logoUrl` (the spec lists one) and returns `headerImageUrl` (the `#GameDataHeader` hero screenshot) instead. The logo is available from `search` results and the games listing.
- **The series link also carries `plat=0`** (`index.php?series=167&plat=0&sort=2`); the platform is the header link with `plat=` and no `series=`. Its text is "<Name> series"; the series name is that text without " series" (matches `search`).
- **Videos are Overview screens too.** Game 75 lists `videoclass` cards (`href` = `.mp4`, `data-thumb` = poster, `data-timestamp` = seconds into the video) under the normal section headings. A video has no full-size still, so its `imageUrl` is the poster.
- **Duplicates differ per section.** In game 75 the 6 repeated image IDs carry *different* screen-type buttons (and, for videos, different `data-timestamp`s) in each section, e.g. image 680 is "Dialogue & Speech" under Modals and Text but "Player Vitals, Collection Counters" under HUD and Overlays. `get_game` returns each screen once (first section) with the union of its screen types and all its sections, and lists the later appearances as `repeats` with that section's screen types.
- **Age-rating badges are image-only** (`<img src="badges/ESRB/…" onclick="…tag=32">`); their names come from the filter menu every page carries (`tag=32` → "ESRB Teen").

The reports' taxonomy for `controls_display` (`taxonomy.json` has 7) is incomplete; `01-network-map.md` §3.3 lists 17 values. Sort has 6 values (0–5), see §3.1.

Ticket #9 (`get_game` HUD + video tabs, 2026-11-20, one live request: the crop fixture below):

- **The tabs carry no game metadata.** `gameData_HUD.php` / `gameData_video.php` answer a bare `.gallery` fragment (no name, no unknown-game signal), so `get_game` always fetches the main page first and `include` decides which of Overview sections, HUD and videos are returned; each tab costs one extra (spaced) request. `include: ["overview"]` makes exactly one request.
- **HUD categories are screen types.** Each `h4.gamedata_category` has `id="ux_<scrn id>"` (e.g. `ux_139` Collection Counters). Cards link to the full screenshot (`href`, `data-thumb`, `data-imageid` = the screenshot's image ID); the crop is the card's `img` src. One screenshot can hold several crops (in different categories).
- **Crop URLs have a double slash** (`https://www.gameuidatabase.com//uploads/uxthumbs/Hades_26888.jpg`); the single-slash URL serves the same JPEG (verified, recorded as a fixture). `get_game` normalises it so `view_screenshots` accepts it.
- **Not every HUD card has a crop.** Some show the screenshot's `_thumb.jpg` (one card in Hades; every card in game 2600). Video cards in the HUD tab show a timestamped frame (`…_<seconds>_thumb.jpg`, `data-timestamp`) while `data-thumb` is the whole-video poster. `get_game` reports `cropped: false` for these.
- **The video tab has three sections:** "Menu Navigation" (one card per video, no timestamp, `scrn=` buttons) and "Screen Transitions" / "Looping Effects" (one card per documented moment: `data-timestamp`, a timestamped poster as `data-thumb`, and one `tag=` button from the video transition/animation dimensions). The same video appears up to 6 times; `get_game` returns each video once with its sections and moments. A game without videos (534, 2600) returns the "Menu Navigation" heading with no cards.
- **The video tab's screen-type buttons are mispaired.** They list the labels alphabetically and the `scrn=` IDs numerically (A Hat in Time 79364: `scrn=6` labelled "Button Prompts (Contextual)"; the Overview and taxonomy say 6 = World Map). `get_game` ignores them and takes video screen types from the main page.
- **The video fragment has stray closing `</div>`s**; cards are collected from the whole fragment, not from inside `.gallery`.

Polite scheduler (ticket #11, no live requests made):

- **Page spacing is 3 s, not "about 1 second".** The spec asks for page requests at least ~1 s apart; given the 429 above (1.5 s finish-to-start, no `Retry-After`), the scheduler waits `pageGapMs` = 3 s between the *end* of one page request and the start of the next (the only spacing never rate-limited so far). It is a constant in `src/site/scheduler.ts` (`DEFAULT_POLITENESS`) and can be lowered if live use shows 1–2 s is safe. Without `Retry-After`, 429/503 back off 5 s, 10 s, 20 s.
- **`challenge-platform` is not a challenge marker.** Cloudflare injects a `/cdn-cgi/challenge-platform/` script into every normal page (all recorded HTML fixtures, including the hex search's HTTP 500). Challenge detection uses `cf-mitigated: challenge`, or on a non-200 the `<title>Just a moment...</title>` / `_cf_chl_opt` markers.
