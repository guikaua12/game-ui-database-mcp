# Game UI Database: taxonomy and request mapping

Researched 2026-11-20 with plain `curl` only (no browser), about 46 requests in total, roughly 30 of them small JSON colour lookups. User-Agent: `Mozilla/5.0 (research; taxonomy indexing)`. The task states that the site's creator approved this work.

Machine-readable output, in the same folder as this report:

- `taxonomy.json`: a pure `{dimension: [ {id, name, parent?, ...} ]}` map.
- `taxonomy_meta.json`: per-dimension param, scope, groupID, notes and the `hex` templates.

One entry has `id: null`: "All Transitions", whose link is `tag=X`.

## 0. Headline: filtered listings are behind a Cloudflare challenge (VERIFIED)

Every `index.php?<filter>` listing URL returned **HTTP 403 with a Cloudflare "Just a moment..." managed challenge** to plain curl. I tested three:

- `index.php?set=1&scrn=100`
- `index.php?set=0&tag=15`
- `index.php?scrn=1`, retested after a pause

These URLs returned **200 with no challenge** in the same session:

- `/`
- `about.php`
- `search.php`
- `search_default.php`
- `gameData.php?id=97`
- `galleryscript/inspector.php?id=1650`
- `tooltip_getColourInfo.php`

So the challenge looks like a path- or query-specific rule on `index.php` listings, not an IP-wide block. I did not try to get past it, for example with a browser UA or a cookie replay.

The MCP server's search-by-category depends on exactly these listing pages. As a result, three things are **not verified over plain HTTP**:

- listing markup
- pagination
- result counts per filter

Hand these to the browser agent, or ask the creator for an allow-rule or API key.

## 1. Where the taxonomy lives (VERIFIED)

- The site is server-rendered PHP with jQuery and Bootstrap. It has **no taxonomy JSON and no taxonomy JS file**.
  - Every filter value is hard-coded as a link (`href` or `onclick="location.href='index.php?...'"`) in the homepage HTML.
  - The same menus are repeated in four places: the desktop navbar dropdowns, the left sidebar `#screenmenu`, the mobile filter modal (`.mob_filters[data-groupID]`), and `about.php`. I parsed the desktop copy and fully diffed it against `about.php` and the second `#screenmenu` copy; they are identical. The mobile modal I compared by item counts per group only. Those counts match, but the modal has no Age Rating group, and its Colour group is a picker that I did not compare.
- First-party JS files loaded by the homepage are `jQuery.loadScroll.js` (lazy image loader), `flickity.pkgd.min.js` and `jquery-ui.min.js` (1.8.5).
  - Only the first is site code, and it has no endpoints. The other two are vendored libraries.
  - All real logic is inline `<script>` in `index.php` and `gameData.php`.
  - CDN libraries (bootstrap, jquery, iro, popper, bootstrap-colorpicker, gtag) were skipped.
- Raw files are saved in `raw/`. `scripts/parse_taxonomy.py` (stdlib HTML parser) and `scripts/build_taxonomy.py` regenerate `taxonomy.json` and `taxonomy_meta.json` from them. Extra labels taken from `raw-games/` are in `extra_games.json`, produced by `scripts/extra_games.py`.

## 2. Dimensions and values

The `groupID` column comes from the mobile modal's `data-groupID` and the game-page badge CSS class `badge_N`; it matches across both.

| Dimension (taxonomy.json key) | URL param | Scope | groupID | # values | Notes |
|---|---|---|---|---|---|
| `screen_type` | `scrn` | screen | – | **188** (186 in the menus + 2 found elsewhere) | Hierarchical; details below |
| `platform` | `plat` | game | 5 | 5 | 1 PC & Console, 2 Mobile & Tablet, 3 Retro Handheld, 4 VR, 5 Playdate |
| `genre` | `tag` | game | 1 | 22 | IDs 1–31 range |
| `game_aesthetic` | `tag` | game | 2 | 5 | 20 2D Art, 21 3D Stylized, 22 3D Realistic, 24 Low Poly, 25 Retro |
| `camera` | `tag` | game | 3 | 5 | 40–44 |
| `theme` | `tag` | game | 4 | 25 | 50–104 |
| `age_rating` | `tag` | game | – | 9 | ESRB 28/33/32/35; PEGI 36/37/38/39/45 |
| `controls_display` | `tag` | game | 5 | 7 (**partial**) | 80 Gamepad, 81 Mouse, 84 Playstation, 85 Xbox, 86 Switch / WiiU, 87 Keyboard, 92 Widescreen. Seen only as game-page badges and quick links; no menu lists this group. Badge links add `plat=1` |
| `ui_elements` (layout) | `tag` | screen | 7 | 11 | 120–136 |
| `ui_style` | `tag` | screen | 6 | 9 | 109 "Flat Styles (Combined)" and 102 "Skeuomorphic Styles" look like aggregates |
| `shape_pattern` | `tag` | screen | 8 | 18 | 121–168 |
| `material_texture` | `tag` | screen | 9 | 14 | 149–176 |
| `colour_hue` | `hex` (1st field) | screen | 20 | 13 hues + 31 "All Warm" + 32 "All Cool" + 0 neutral | 1 Red … 13 Pink. **Caveat:** the menu's "Red" link `hex=1-1-0-0` is the same string the picker builds for "Red (Neon)" (C-G-0-0 with G=1). It may therefore select only the Neon shade, not the whole hue family (unverified) |
| `colour_shade` | `hex` (2nd field) | screen | – | 18 + 0 neutral | Taken from the colour JSON endpoint (see §4) |
| `video_transition` | `tag` | video | 12 | 11 + 1 placeholder | The "All Transitions" link is literally `tag=X` (broken placeholder) |
| `video_animation` | `tag` | video | 13 | 6 | 222–238 |
| `content_set` | `set` | – | – | 2 | 0 = games grid, 1 = screenshots grid |
| `video_toggle` | `vid` | – | – | 2 | Labels are **guesses**. "Show All Videos" is `set=1&vid=1`, but the checkbox class is `videofirst` and `search_default.php` adds `vid=1` to screen-type links. `vid=1` may mean "videos first" rather than "videos only" |
| `sort` | `sort` | – | – | 2 | 1 and 2 seen; meanings are **guesses** (see §3) |

**No counts per value** appear in any fetched page, so the `count` field is omitted. The `.mobmodal_total` class exists in CSS and JS but is empty on the homepage. The only counts are site totals on the homepage: 2,002 games, 79,940 screens and 2,572 videos. The meta description still says "1,300 games / 55,000 screenshots", which is out of date.

**No year or release-date filter** and **no developer or publisher filter** exist in the menus. A game's year appears only as text on its game page.

### Screen types (`scrn`): structure (VERIFIED from menu HTML)

- **Top groups (8):**
  - Screen Categories
  - Title & System Menus
  - Game States
  - Stats and Resources
  - Information
  - Meta-Game Features
  - HUD: Info & Notifications
  - Gameplay & Controls
- **Sections:** each top group has `headingSmall` sections, such as TITLE, SETTINGS, PRE-GAME and HUD MESSAGES.
- **Dropdowns:** inside sections there are collapsible dropdowns. When a dropdown has an "All …" link, that link's ID is the parent. For example, `21` "All Settings Options" is the parent of 35, 28, 29, 30 and 27.
  - The output records `parent` (that ID) and `is_group: true` on the "All …" entry.
  - Some dropdowns have no "All" link, for example Unlocked Units, Friends & Players, Chat & Communication, Online Play, Level Editor, Decals & Liveries and Content Discovery. Their children have `parent: null` and the dropdown name in `placements[].dropdown`.
- **Aggregate IDs ≥ 900:**
  - 902 All Modals & Popups
  - 903 Tutorials
  - 904 All Gameplay & HUDs
  - 905 Maps
  - 906 Items & Unlocks
  - 907 Buttons & Controls

  The 903–907 links use `set=0&scrn=…`.
- **IDs placed more than once:**
  - 55 Leaderboards (Game End, and Service & Social at section level after the Online Play dropdown)
  - 113 Chat Shortcuts & Emotes (Chat & Overlay Menus)
  - 83 "Profile & Game Totals", also labelled "Player Profiles"
  - 156 "Objective", also labelled "Notification"

  All placements are kept in `placements[]`.
- **Hidden in menu (`display:none`):** 109 Information Hub and 118 Video Player.
- **Not in any menu:**
  - `68` "Inventory: Home & Directory", found through `search.php?t=inventory`
  - `166` "Enemy Indicators", found as an image tag on game pages that a sibling agent saved in `research/raw-games/` (parsed as data only)

  The menu is therefore **not the complete list**, and more hidden IDs probably exist. The ID range in use runs to 200, with gaps.
- **Aliases:** stored as `aliases: [{name, source}]`, from two kinds of source:
  - Image-tag labels from `gameData.php` buttons and `search.php`. These are more specific names, for example 26 "Settings: Menu", 71 "Inventory: Browse", 43 "Pre-Game & Lobby" and 158 "Notification: Unlocks & Achievements".
  - Curated shorthand labels from `search_default.php`, for example 71 "Inventory". These are flagged separately because they are not canonical; "Inventory" is also the image label of 100.

## 3. How IDs reach the backend

All filtering is a **GET to `index.php` with query params**. The homepage and game-page JS contain no POST and no XHR for results, so pages appear to be server-rendered. The listing-page JS itself could not be seen because of the challenge.

| Param | Values | Evidence |
|---|---|---|
| `set` | `0` games, `1` screenshots | Menu links. Screen and video tags always add `set=1` |
| `scrn` | screen-type ID | Sidebar links `index.php?&scrn=N` |
| `tag` | tag ID; **comma-separated list for multi-select** | VERIFIED in `removeFilter()` JS: `params.get('tag').split(',')`, then rejoined with `,` |
| `plat` | 1–5 | Platform links. Also combined, e.g. `plat=1&tag=87` |
| `hex` | colour spec, see below | Colour menu, picker JS, inspector |
| `vid` | `0` / `1` | `.videofirst` checkbox JS toggles `vid=0` and `vid=1` in the current URL |
| `sort` | `1`, `2` | `sort=1` on "Show All Games", "Browse All Screens" and "Daily Updates"; `sort=2` on "New Game Releases" and series links. **Meanings are guesses:** 1 = recently added, 2 = release date |
| `text` | free text | `index.php?text=<word>&set=1`. Searches OCR'd screenshot text (`search.php` reports "Find 'inventory' in Screenshots: 2303 RESULTS") |
| `series` | series ID | `index.php?series=147&plat=0&sort=2` (Blasphemous series). `series.php` returns 404, so the series list cannot be enumerated |
| `autoload` | imageID | Appended to open the inspector on a specific image |

Combining params is verified only for what appears in links: `plat + tag`, `scrn + vid`, `set + tag`, `set + hex`, `series + plat + sort`. Whether `scrn` accepts commas, and whether `tag` lists are combined with AND or OR, is **unverified**.

**Pagination: unknown.**

- The fetched pages contain no `page=`, `offset=`, `limit=` or "load more" code.
- `jQuery.loadScroll.js` only lazy-loads thumbnails that are already in the DOM (`data-thumb` to `src`).
- The `imageGallery` array is built client-side from `.portfolio-item a[data-imageid][data-size][data-title][data-thumb][href]` elements rendered by PHP.
- Listings may therefore render everything at once, or paginate in markup I could not see because of the challenge. **The browser agent needs to verify this.**

`hex` templates seen verbatim (C = hexColourID, G = hexGroupID). The meaning of the trailing fields is **unverified**.

- `C-1-0-0`: menu hue links, e.g. `1-1-0-0` labelled "Red", `31-1-0-0` = All Warm Hues. This collides with `C-G-0-0` for G=1 (Neon); see the caveat in §2
- `C-G-0-0`: the colour-picker "group" button
- `C-G-2`: `search_default.php` and the image colour submenu, e.g. `8-3-2` = Teal (Deep)
- `C-G-0` / `C-G-1`: palette links in the image inspector, e.g. `1-16-0`, `1-3-1`
- `RRGGBB-1-2`: free hex search
- `RRGGBB-0-2`: the "search this hex" link in the image submenu

### `hex` as checked for ticket #8 (2026-11-20)

These findings come from the colour-bar JavaScript in the recorded listing pages and from 5 live requests: `tooltip_getColourInfo.php?hex=840401`, plus the `/?set=1&hex=` listings `1-10-0`, `840401-1-2`, `840401-0-2` and `840401-1-1`.

- **`hex` is a comma-separated list**, one entry per colour bar. The JS joins the bars with `,`. Only single entries were tested.
- **Group mode is `<hueId>-<shadeId>-<accent>[-<harmony>]`.**
  - Field 3 is 1 for "Show Accents Only" (the `colouraccents` toggle). Otherwise the site sends 0 (picker, shade grid) or 2 (`refreshHexQuery`). Earlier counts showed `1-1-0` = `1-1-2`.
  - Field 4 is the colour-harmony ID from the harmony dropdown: 1 Monochromatic, 2 Analogous, 3 Complementary, 4 Triadic, 5 Tetradic, 6 Split-Complementary. 0 or omitted means none. Note that the dropdown's `data-harmony` keys and icon names don't match its labels.
  - `/?set=1&hex=1-10-0` (Red, Dark) gives 2,116 screens with no redirect, so three fields are enough.
- **Hex-code mode is `<rrggbb>-<expand>-<accent>[-<harmony>]`.** Field 2 is **not a shade**. It is the "Improve Hex Accuracy" toggle (`colouraccuracy`, tooltip "Show Fewer Results"): 1 means a broad match (the default), 0 means a stricter one.
  - `840401-1-2` gives 654 screens and is what the site's "Search for #hex" button sends.
  - `840401-0-2` gives 425 screens, and its page renders `colouraccuracy` checked.
  - `840401-1-1` gives 262 screens with `colouraccents` checked, so field 3 = 1 is the accent flag here too.
- **The full shade list has 18 groups**, matching the bundled taxonomy. The listing page's shade grid (`a.hexGroupCircleHover[data-group]`, with descriptive tooltips) lists 1–18. 0 is neutral.
- **A hue link doesn't cover every shade.** The hue menu's "Red" is `1-1-0-0`, which uses shade 1 (Neon). `01-network-map.md` §3.4 counted 1,140 screens for `1-1-0`, fewer than the 2,116 measured here for Red (Dark), so it can't be the whole Red family. `1-0-0-0` returns 0. No "any shade" form is known.
- **The lookup JSON has no `groupName`**, although the site's JS reads one. `colourName` already includes the shade, e.g. "Red (Dark)".
- **What the MCP sends:**
  - a hue with a shade: `hue-shade-0`, or `-1` with `accentOnly`
  - a hue without a shade: shade 1, as the site's hue menu does, and `appliedFilters` names Neon
  - a hex code: `tooltip_getColourInfo.php`, then the group form
  - `exact: true`: `rrggbb-1-2`, or `rrggbb-1-1` with `accentOnly`
- **Still unknown:**
  - whether some value of field 2 selects every shade of a hue, and what shade, if any, `31` and `32` (All Warm Hues and All Cool Hues) honour
  - what the lookup returns for greys (expected: hue 0 with a neutral shade), and whether `0-<shade>-0` lists neutral screens
  - whether field 3 = 0 and = 2 also match in hex-code mode
  - how a comma list of colours combines (AND or OR)

## 4. Other endpoints (all plain GET, no auth)

| Endpoint | Returns | Status |
|---|---|---|
| `tooltip_getColourInfo.php?hex=RRGGBB` | **JSON** `{"hex","hue","saturation","brightness","colourName","hexColourID","hexGroupID"}` | VERIFIED 200, `application/json`. The only JSON endpoint found. Maps any hex to the site's hue and shade IDs |
| `search.php?t=<text>` | HTML fragment of typeahead results: an OCR text hit count, `scrn` matches with full names, and games (`gameData.php?id=`) with year | VERIFIED 200. **A usable name-to-ID resolver** |
| `search_default.php` | HTML of curated quick links | VERIFIED 200 |
| `gameData.php?id=<gameID>` | Full game page: all screenshots as `.portfolio-item` with `data-imageid`, `data-title` (screen-type caption), `data-size`, `data-thumb`, `href` (full image or mp4), plus `uxbtn` buttons per image with the real `scrn` IDs, and game badges (tags with `badge_N` group) | VERIFIED 200, not challenged |
| `galleryscript/inspector.php?id=<imageID>` | HTML: palette (colour names, HSB, hex, `hex=` links), colour harmony, screen types with descriptions, OCR text | VERIFIED 200 |
| `galleryscript/inspector_OCR.php?id=&w=&h=` | OCR word boxes | Seen in JS, not fetched |
| `tooltip_coloursAJAX.php?id=<imageID>` | Per-image colour menu | Seen in JS. Returned a 4-byte body with no id |
| `gameData_HUD.php?id=&t=`, `gameData_video.php?id=&t=` | Game sub-pages | Seen in links, not fetched |
| `videoInspectorPlayer_videojs.php?imageID=` | Video player iframe | Seen in JS |

Trap: on `gameData.php`, each gallery anchor's `data-url="index.php?scrn=<N>"` actually contains the **imageID**, not a screen type. Take real `scrn` IDs from the `button.uxbtn` `onclick` only.

## 5. robots.txt, sitemap, terms (facts only)

- **robots.txt** is the Cloudflare-managed "content signals" version, plus a site-added block.
  - `User-agent: *` has `Allow: /` with `Content-Signal: search=yes, ai-train=no, use=reference`. No `ai-input` signal is set.
  - The file explicitly **disallows `ClaudeBot`, `Claude-User`, `Claude-Web` and `anthropic-ai`**, along with GPTBot, ChatGPT-User, CCBot, Google-Extended, Perplexity-User, FireCrawl, Amazonbot, Bytespider and others, from `/`.
  - Its header asserts EU DSM Directive Art. 4 reservations.
- **Sitemap:** none. `/sitemap.xml` returns 404 and robots.txt has no `Sitemap:` line.
- **Terms of use / API:** no terms or privacy page is linked anywhere, `about.php` does not mention scraping or an API, and there is no public API.
  - The homepage sidebar shows a **"NO AI" badge** (`badge_NOAI.jpg`) under the creator's profile.
  - The meta description says "Explore over 1,300 games…", and the author is Edd Coates.
- `series.php`, which is linked in the nav, returns 404.
- My requests used a generic UA, not a Claude UA. Permission rests on the creator approval stated in the task. The disallow rules for Claude agents and the "ai-train=no / NO AI" signals should go to the user and the creator for an explicit decision.

## 6. Verified vs guessed

- **Verified:**
  - All IDs and names in `taxonomy.json`, except where marked otherwise
  - `tag` comma multi-select
  - Param names
  - The colour JSON endpoint and the shade-group IDs (sampled at hue 0)
  - The Cloudflare 403 on listings
  - robots, sitemap and terms facts
- **Guessed or unverified:**
  - `sort` and `vid` meanings
  - Whether menu hue links (`C-1-0-0`) select the whole hue family or only the Neon shade
  - Trailing fields of `hex`
  - Whether `scrn` accepts several values
  - AND vs OR semantics of tag lists
  - Pagination
  - Whether 109 and 102 aggregate the other UI styles
  - Whether video tags also need `vid=1`
  - Completeness of `controls_display` and of screen types not in the menus (only `68` confirmed)
