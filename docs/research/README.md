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
- **Game tabs:** every sampled game page (534, 75, 2600) renders `#tab_HUD` visibly and `#tab_video` with `style="display: none"`, revealed by JS when the page has `videoclass` items. All three have HUD content (but not every game does: see the code review below). Game 75 (A Hat in Time) has 43 overview anchors for 37 unique image IDs, so duplicates exist.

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

Bundled taxonomy for ticket #5 (2026-11-20, from the fixtures already recorded; no new requests) found:

- **Controls & display and sort come from listing pages, not the homepage.** The homepage fixture (`/`) has no `tag=80`–`96` links, no `sort=3`–`5` and no `scrn=901`. The listing fixtures (`/?set=0`, `/?set=1&scrn=71&tag=9,15`) have all 17 controls/display tags (labels from their `<span>`s, e.g. 86 is "Switch / Wii U", 83 "Free Pointer", 96 "CRT & Letterbox") and a sort dropdown labelled 1 "Recently Added", 3 "Z-A", 2 "Release Date (Newest)", 4 "Release Date (Oldest)", 5 "Meta Score". Sort 0 has no link (it is the default order, A-Z). A homepage-based taxonomy refresh must overlay the bundled snapshot rather than replace it.
- **`scrn=901` is "Main Menus".** It is linked only from the listing pages' mobile screen-type bar (`a.platbar_screentype`), next to 1 "Title Screens", 904 "HUDs", 21 "Settings", 905, 906 and 903. It is not in `taxonomy.json`; the bundled taxonomy adds it under "Screen Categories".
- **"All Transitions" (`tag=X`) is left out** of the bundled taxonomy: it is a broken link, not a value.

Browse tools for ticket #6 (2026-11-20, 9 live requests through the recorder) found:

- **The canonical listing order is not "`set` first, then the rest as in the spec".** The site 301s any other order (staying on `/?`) to `set, scrn, sort, vid, plat, series, tag, hex, text`. Probe: `/?set=1&text=hades&series=167&hex=1-1-0&tag=13&plat=1&vid=1&sort=2&scrn=1` → `301 Location: /?set=1&scrn=1&sort=2&vid=1&plat=1&series=167&tag=13&hex=1-1-0&text=hades`; likewise `/?set=0&series=167&sort=2` → `/?set=0&sort=2&series=167`. `/?set=1&scrn=71&tag=9,15` is already canonical. The browse tools send this order, and follow at most one redirect if it stays on `/?` (never to `index.php`). The 301 fixtures were deleted afterwards: the fake site keys fixtures by sorted params, so a 301 would shadow its own target.
- **Sort IDs 2 and 4 confirmed.** `series=167` (Hades) with `sort=2` lists Hades II (2025) then Hades (2018); `sort=4` the reverse. **Sort 3 and 5 confirmed in the final pass** (fixtures `/?set=0&sort=3&series=167` and `sort=5`): `sort=3` lists Hades II then Hades with no subtitle (Z–A by name); `sort=5` appends the Meta Score to the card name (`Hades II<br><span>93%</span>`, then Hades with no score), so 5 is Meta Score. `browse_games` does not expose the score. With a release-date sort, the games grid appends the year to the card name (`<p class="card-text">Hades II<br><span>2025</span></p>`); `browse_games` returns it as `year`.
- **The total is `var totalimages`; the page also has `var total`** (same value) and `SHOWING <span>N SCREENS</span>`. When everything fits on page 1, `var currScreen` equals the total (`set=0&tag=13`: 37 and 37). An empty listing is a normal 200 page with `totalimages = '0'`, `currScreen = '0'` and an empty `#gallery` (`/?set=1&scrn=71&text=qxzjvwk%20zzqj`; a `%20` in `text` is accepted without a redirect).
- **Every listing page carries the full series menu** (`a.filterDiv_series_opt[href*="series=<id>"]`: 385 links, 192 unique series IDs in `/?set=0`). The homepage does not, hence no series in the bundled taxonomy. `browse_*` take a series ID as is (named from that menu) and resolve a series NAME through `search.php` `SERIES` rows.
- **Video posters in listings use a doubled slash** (`https://www.gameuidatabase.com//uploads/video/…_<timestamp>_thumb.jpg`), as `01-network-map.md` §3.6 notes; the MCP collapses it. Listing posters carry the timestamp in the file name, unlike some game-page posters.

Colour filter for ticket #8 (2026-11-20, 5 live requests through the recorder; details in `02-taxonomy.md` § "`hex` as checked for ticket #8"):

- **In hex-code mode the second `hex` field is not a shade.** The spec says `hex=<rrggbb>-1-2` is an "exact match" and `01-network-map.md` §3.4 calls B a shade ID. In fact B is the "Improve Hex Accuracy" toggle: 1 is a broad match, 0 a strict one. `840401-1-2` gives 654 screens, `840401-0-2` gives 425. `-1-2` is still what the site's own "Search for #hex" button sends, so `exact: true` sends it, as the ticket asks; it means "this hex code" rather than "its hue and shade".
- **The fourth field is the colour harmony** (1–6, from the harmony dropdown), not unknown. **`hex` takes a comma-separated list** of colours.
- **The accent flag works in both modes.** `840401-1-1` gives 262 screens with "Show Accents Only" checked.
- **The hue menu's "Red" link (`1-1-0-0`) is Red (Neon) only**, not the whole hue: 1,140 screens against 2,116 for Red (Dark) `1-10-0`. The browse tools send shade 1 for a hue given without a shade, as the site does, and name it in `appliedFilters`.
- **All 18 shade IDs are confirmed** by the shade grid on colour listings; they match the bundled taxonomy.

Listing pagination for ticket #7 (2026-11-20, 2 live requests through the recorder) found:

- **`queryScreens.php` pages the games view the same way.** `queryScreens.php?set=0&curr=50` answers a 50-card games-grid fragment (`a.clickItem`, same markup as page 1, no repeats of page 1) with `var currScreen = '100'` and no total.
- **Past the end is an empty 200, not an error.** `queryScreens.php?set=1&scrn=71&tag=9,15&curr=150` (total 107) answers `200` with no items and `var currScreen = '150'` (the requested offset, not advanced). The last real page (`curr=100`) gives `currScreen = '107'` = the total. The browse tools end the list when `currScreen` reaches the page-1 total, a page has no items, or `currScreen` does not advance.
- **`curr` offsets 1–49 remain unconfirmed and are not relied on.** A cursor points at a page the site itself offered (`/?` for page 1, else a `currScreen` value) plus a count of that page's items already returned; `limit` slices that page, so the MCP only ever requests the URLs the site's own "load more" requests.

Ticket #10 (`get_screenshot_details`, 2026-11-20) found:

- **Palette percentages do not add up to 100.** Image 19649's four swatches carry `data-percent` 13.34, 1.2, 1.3 and 0.1 (about 16 in total). What `data-percent` measures is unverified. The tool returns the site's values unchanged and does not rescale them. Ticket #10's acceptance criterion ("add up to about 100") was written before this was known.
- **Read the palette from the bar, not the rows.** The `.hexSquare_Inspector` swatches carry the right `data-hexColourName` / `data-hexGroupName` (Aqua / Dullest). The `#inspector_hexrows` list below them has `data-hexGroupName="Pure"` on every row and colour names shifted by one row. `data-colourid` is the hue ID and `data-groupid` the shade ID (row link `hex=9-17-0`). Hex case is mixed (`091315`, `F1B645`); the tool lowercases it.
- **Neutral swatches have no names.** `e5e5e5` has `colourid=0`, `groupid=0` and empty name attributes.
- **An unknown image ID answers `200`** (`inspector.php?id=99999999`, 5.4 KB). The page stops right after the palette box opens: no harmony, visual properties, screen types or text containers.
- **Video IDs get a different inspector page** (`inspector.php?id=79362`, A Hat in Time's menu-flow video, 12 KB). It has no `#pills-tabContent`, palette, harmony or text. Its hint box uses `fa-film` ("scrub through frames") instead of `fa-font`. It has visual properties (video tags such as 220 and 238) and screen types, and each screen type carries an `<img>` frame still (`…_<seconds>_thumb.jpg`). The tool's rule: `#inspector_screentypes_data` present means a real screen; otherwise `#pills-tabContent` present means an unknown ID; otherwise the markup changed.
- **Visual-property tags carry no name.** Each is only a `tag=<id>` link, a badge icon and a sentence ("These menu elements are arranged in a **list**."). The tool takes the name and dimension from the bundled taxonomy (tag 133 = "List Menu", `ui_elements`) and omits them for a tag ID the taxonomy does not know.
- **OCR text lines are separated by `<br>`.** The tool returns them joined with newlines.

Persistent cache (ticket #12, no live requests made). Decisions beyond the spec:

- **`RateLimitedError` triggers the stale fallback**, like a network error, a 5xx or a Cloudflare challenge. After the scheduler's retries the site is still saying "back off", and serving the expired copy (marked `stale: true`) is better for the agent and for the site than an error that invites another retry.
- **`refresh: true` never falls back to stale data.** It skips cache reads, as the spec says, so a refresh that fails returns the error.
- **A response the caller rejects is never cached.** The cache stores what the site module returns after parsing, so an unknown game (302), an unknown inspector ID, changed markup (`ParseError`) or a non-image answer under `/uploads/` is not stored. The hex search's HTTP 500 parses as a valid result, so it is cached and refreshed like any other search and does not count as a failure.
- **Stale results also carry `fetchedAt`** (ISO 8601) next to `stale: true`, and the text says why the site could not answer.
- **The image registry is not a cache entry.** It lives in `<cacheDir>/image-registry.jsonl`, never expires and does not count towards `GAMEUI_CACHE_MAX_MB`. With `GAMEUI_CACHE=off` it stays in memory.
- **Cached parsed results are keyed by package version.** A release never reads results parsed by older code, so every upgrade refetches JSON entries. Image bytes are kept across versions.
- **Identical concurrent calls share one request.**
- **Cached results keep the taxonomy labels they were parsed with** (search filter dimensions, game tag badges, inspector visual tags). A taxonomy refresh (#13) relabels them only when they expire or on `refresh: true`.


Live taxonomy refresh (ticket #13, no live requests made; proven against the recorded homepage `/`). Decisions beyond the spec:

- **What the homepage covers.** Screen types come from the left sidebar `#screenmenu` (the page has two identical copies; the first is read): `.screenmenu_card` groups, `span.headingSmall` sections (upper case on the site, matched to the snapshot's "Title"-style names case-insensitively), `a.dropdown` + `div.screenmenu_sub` dropdowns, `display: none` links as `hidden`. Tag, platform and colour-hue values come from the desktop navbar's `a.dropdown-item.submenu` labels (Platform, Genre, Game Aesthetic, Camera, Theme, Age Rating, Elements, UI Style, Shape & Pattern, Material & Texture, Colour, Transitions, Animations) and the `onclick` links in the `div` after each. The recorded homepage gives exactly the bundled values minus `scrn` 901/68/166, hue 0 (Neutral), and all controls/display, shade and sort values, which the homepage never shows.
- **The refresh overlays, it never removes or renames.** New IDs are added at their homepage menu path, a new label of a known ID becomes an alias. A value missing from the homepage stays (it may be one the menus never listed). The regeneration script uses the same overlay and lists the values only the snapshot has, for a human to review.
- **The bundled snapshot counts as a cache entry fetched on its `capturedAt` date.** The first homepage request happens only once that is 7 days old (or a later homepage parse is). A parse with fewer than 60 % of the bundled values in any homepage dimension is rejected (`ParseError`, never cached). After any failure the bundled snapshot is used and the homepage is tried again after 6 hours (in memory; a restart tries again). The refresh rides on the tool call that needs the taxonomy, before its own request; `refresh: true` on a tool does not force it.

Code review of `v1` (2026-11-20, 2 live requests through the recorder: game 843's HUD tab and main page) found:

- **A game can have no HUD content.** A Case of Distrust (`gameData.php?id=843`) still shows the HUD & GAMEPLAY tab, but `gameData_HUD.php?id=843&t=` answers an 86-byte fragment: an empty `<div class="gallery" data-id="2">` (no heading, no cards) and the `videoHover()` script. `get_game` returns `hud: []` and says "No HUD & Gameplay elements for this game."; a fragment without any `.gallery` is still a markup error.
