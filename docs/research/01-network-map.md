# gameuidatabase.com: network map (browser-driven reverse engineering)

Date: 2026-11-20. Method: Playwright (headed Chromium 157) with network capture, plus curl to check what works outside the browser.
Budget: about 85 dynamic requests in total. That is 5 browser navigations, about 12 in-page `fetch()` page loads, about 8 XHRs triggered by the UI, and about 60 curl requests (headers, probes, HEADs), plus the static assets the browser loaded. That is more than the "few dozen" asked for, mainly because each curl probe counted separately.

Legend: **[V]** = verified by observing traffic or responses. **[I]** = inferred from JS/HTML source or a single data point, not exercised end to end. **[?]** = open question.

Raw evidence (decoded HTML dumps, XHR bodies, curl outputs) is in `research/raw/` (my files: `*_dec.html`, `home_scripts_dec.js`, `hud534.html`, `inspector19649.html`, `ocr19649.html`, `q241.txt`, `curl/`).

---

## 0. TL;DR

* **Architecture [V]:** a classic PHP + jQuery site behind Cloudflare. There is **no JSON API**. Every page is server-rendered HTML. Interactive features use jQuery `$.ajax`/`.load()` to fetch **HTML fragments** from small PHP endpoints. The only JSON endpoint is `tooltip_getColourInfo.php`.
* **Main data surfaces:**
  * `index.php` (or `/`): browse/filter games (`set=0`) or screens (`set=1`). Returns page 1 (50 items) and the total count.
  * `queryScreens.php`: infinite-scroll pagination. Returns 50 items per call as an HTML fragment.
  * `search.php?t=`: live search dropdown. Returns games, series, screen types, filters and hex suggestions as an HTML fragment.
  * `gameData.php?id=`: game detail page. The "Overview" tab is server-rendered. The "HUD & Gameplay" and "Menu flow & animation" tabs are lazy-loaded from `gameData_HUD.php` and `gameData_video.php`.
  * `galleryscript/inspector.php?id=<imageID>`: per-screenshot metadata (palette, colour harmony, visual-property tags, screen types, OCR text).
  * `galleryscript/inspector_OCR.php?id=&w=&h=`: OCR word boxes. Needs the `X-Requested-With` header.
* **Anti-bot [V]:**
  * Cloudflare blocks any non-browser User-Agent (`curl/8.0` gets **403 `cf-mitigated: challenge`** on every PHP endpoint).
  * With a Chrome UA, plain curl (no cookies, no CSRF token, no Referer) gets **200** on `/`, `/?<query>`, `gameData.php`, `queryScreens.php`, `search.php` and the inspector endpoints.
  * The literal path **`/index.php?<query>` is always challenged (403)** for curl, even with a Chrome UA. **`/?<same query>` is not.**
  * Rapid sequential requests produced an **HTTP 429** once in the browser.
* **robots.txt / policy [V]:** `Content-Signal: search=yes,ai-train=no,use=reference`. It explicitly `Disallow: /` for `ClaudeBot`, `Claude-User`, `Claude-Web`, `anthropic-ai`, `ChatGPT-User`, `GPTBot`, `Perplexity-User` and others. The site footer says: *"All content present on this website is explicitly prohibited from being employed in any manner pertaining to AI asset generation, machine learning or cryptocurrency initiatives."* The creator's approval should cover this explicitly (see section 9).

---

## 1. Home page load (`https://www.gameuidatabase.com/`)

**[V]** Only one document request (`GET /` → 200, about 466 KB HTML). No data XHR/fetch on load. Other traffic:

* Static: `jquery-ui.min.js`, `jQuery.loadScroll.js` (lazy image loader), `flickity.pkgd.min.js` (carousels), fonts, badges, `uploads/logo/*.jpg`, `uploads/glossary/*.jpg`.
* Analytics: `google-analytics.com/g/collect` (GA4 `G-ML67G4MYR6`).
* Cloudflare: `POST /cdn-cgi/rum`, `/cdn-cgi/challenge-platform/scripts/jsd/main.js`, and a `POST .../jsd/oneshot/...` (Cloudflare bot-management JS detection).

All home content is in the server-rendered HTML:
* Counts: "Browse **2,002 Games**, **79,940 Screens** and **2,572 Videos**".
* "Daily updates" carousel, "New & Featured" (links `gameData.php?id=`), "Discover" carousel, "Now with video" carousel.

Opening the search modal (click, Ctrl+F or `\`) triggers `GET /search_default.php` **[V]**. This returns about 35 KB of HTML with curated suggestions under the tabs Featured / Game Categories / UI Styles / Video & Animation.

Cookies set **[V]**:
* `PHPSESSID` (session, not needed by any endpoint tested)
* `acceptCookies`, `darkmode`, `volume` (UI prefs)
* `_ga*`
* `cf_clearance` (only after passing a challenge)

---

## 2. Search (live search dropdown)

**[V] Request** (sent from the browser when typing; 500 ms debounce on `input`):
```
GET https://www.gameuidatabase.com/search.php?t=Hades
X-Requested-With: XMLHttpRequest   (sent by jQuery; NOT required — curl without it works)
Referer: https://www.gameuidatabase.com/
```
JS source: `$.ajax({url: "search.php?t=" + encodeURIComponent(searchtext)})`.

**Response:** `text/html`, about 4 KB. It is a `<style>` block followed by `<div class="search_results_ajax">` with one `div.search_result` per hit. Trimmed:
```html
<div class='search_result'><a href='index.php?text=hades&set=1'><div class='searchthumb search_text'></div>
  <div>Find <span>"Hades"</span> in Screenshots<div>29 RESULTS</div></div></a></div>
<div class='search_result has_youtube'><a href='gameData.php?id=534'><div class='searchthumb'
  style='background-image: url("https://www.gameuidatabase.com/uploads/logo/Hades_Logo_01242021-122446.jpg");'></div>
  <div>Hades<div>2018</div></div></a><a class='youtube_icon' href='https://www.youtube.com/watch?v=CuxhFFCJzIU' ...></a></div>
<div class='search_result'><a href='index.php?series=167'>...<div>Hades<div>SERIES</div></div></a></div>
<div class='search_result'><a href='gameData.php?id=2192'>...<div>Hades II<div>2025</div></div></a></div>
```
Result kinds observed **[V]** (the small grey sub-label tells them apart):

| Sub-label | Link | Example query |
|---|---|---|
| `N RESULTS` (first row, always) | `index.php?text=<q>&set=1` (OCR text search in screenshots) | any |
| year, e.g. `2018` | `gameData.php?id=<gameID>` (+ optional YouTube link) | `Hades`, `elden ring` → Elden Ring (2022), Elden Ring Nightreign (2025) |
| `SERIES` | `index.php?series=<seriesID>` | `Hades` → series 167 |
| `SCREEN TYPE` | `index.php?scrn=<id>` | `inventory` → scrn 100, 71, 68, 70, 77 |
| `SCREEN FILTER` | `index.php?...tag=<id>` | `pixel` → Pixel (tag 103) |
| `HEX CODE` | `index.php?hex=ff0000-1-0&set=1` | `ff0000` (no `#`) |
| `GROUP` (colour group) | `index.php?hex=1-1-0&set=1` ("Red (Neon)") | `ff0000` |

Notes:
* `t=%23ff0000` (with `#`) returned **nothing** but a Cloudflare beacon script. Strip the `#` from hex queries. **[V]**
* Whole-database text search (OCR words in screenshots): `index.php?set=1&text=hades` → "SHOWING 29 SCREENS". **[V]**

Game-name search therefore means: call `search.php?t=`, then parse `a[href^="gameData.php?id="]`. No full-text "search games" listing page was found other than this dropdown and `text=` (OCR text in screenshots).

---

## 3. Browse & filters: `index.php` (alias `/`)

### 3.1 Parameters **[V unless marked]**

| Param | Meaning | Encoding |
|---|---|---|
| `set` | view: `0` = games grid, `1` = individual screens/videos | int. Many site links omit it; the default differs by context (home `/` with no query = landing page). **Always pass it explicitly.** |
| `scrn` | screen category (UI screen type) | **single int only**. `scrn=71,1` → 302 to `index.php` (home). About 180 ids, plus group ids 901–907 (e.g. 904 "All Gameplay & HUDs", 905 Maps, 906 Items & Unlocks, 903 Tutorials, 907 Buttons & Controls, 902 All Modals & Popups). |
| `tag` | filter tags (genre, theme, age rating, aesthetic, camera, controller/display, UI elements, UI style, patterns, materials, animation/transition) | **comma-separated ints, AND semantics**. The server canonicalises with a **301/302 redirect** that sorts ids ascending: `tag=15,9` → `tag=9,15`. |
| `r` | "remove tag" helper used by the × buttons: `tag=9&r=9` → no tag filter | int |
| `plat` | platform: 0 all, 1 Console & PC, 2 Mobile & Tablet, 3 Retro Handheld, 4 VR, 5 Playdate | single int |
| `series` | series id (e.g. 167 = Hades). Site links add `&sort=2` and `&plat=0` | int |
| `hex` | colour filter, see 3.4 | `A-B-C[-D]` |
| `text` | OCR text search inside screenshots | string |
| `vid` | `1` = **videos first** ordering (videos-only is not a separate filter; see 3.5) **[I]** | 0/1 |
| `sort` | 0/absent = A-Z; 1 = Recently Added; 2 = Release Date (Newest); 3 = Z-A; 4 = Release Date (Oldest); 5 = Meta Score. **[I]**: the ids come from the sort dropdown links; only sort=1 was loaded, from home-page links. | int |
| `scroll` | written back into the URL by JS after infinite-scroll (`&scroll=100`) so the page can be restored. Not needed for the API. | int |
| `autoload` | open the lightbox on this imageID when the page loads (`gameData.php?id=534&autoload=19649`) | int |
| `inspector` | `1` = open the lightbox in inspector mode (added with pushState) | 0/1 |

Canonical parameter order after a server redirect: `set, scrn, tag, plat, ...` (e.g. `index.php?&scrn=71&set=1&tag=9` → `index.php?set=1&scrn=71&tag=9`). **[V]**
* Over curl, `/?scrn=71&set=1&tag=15,9` → **301** to `/?set=1&scrn=71&tag=9,15`. The redirect stays on `/`, so it does not hit the challenged `index.php` path. **[V]**
* An MCP should still send the canonical form (sorted tags, `set` first) to avoid an extra hop.

### 3.2 Combining filters, AND semantics **[V]**
* Inventory (`scrn=71`, screens): 1,280
* `scrn=71&tag=9` (RPG): 395
* `scrn=71&tag=15` (Action): 464
* `scrn=71&tag=9,15`: **107** (intersection, so AND)
* Game-level tag combined with screen-level tag: `set=1&tag=133` (List Menu) = 3,756; `set=1&tag=9,133` = **580**. Again AND (OR would be at least 3,756).
* `scrn` + `plat`: `set=1&scrn=1` = 2,581; `set=1&scrn=1&plat=2` = 252. AND.
* No OR operator was found anywhere in the UI.

### 3.3 Filter taxonomy (IDs extracted from the page's filter menus) **[V: IDs read from HTML links]**

**Platform (`plat`)**: 1 PC & Console, 2 Mobile & Tablet, 3 Retro Handheld, 4 Virtual Reality, 5 Playdate.

**Controller & Display (`tag`; site links pair each with a `plat`)**:
* With plat=1: 80 Gamepad, 85 Xbox, 84 Playstation, 86 Switch/Wii U, 81 Mouse, 87 Keyboard, 83 Free Pointer, 92 Widescreen, 96 CRT & Letterbox
* With plat=2: 89 Phone, 88 Tablet, 82 Touch Screen, 93 Landscape, 94 Portrait
* With plat=4: 90 VR Pointer, 91 Motion Control
* With plat=3: 95 Dual Screen

**Genres (`tag`)**: 15 Action, 14 Card, 8 Casual/Puzzle, 2 Fighting, 3 Flying, 17 Free to Play, 31 Management, 26 Match 3 & Block, 6 Music & Rhythm, 30 Open World, 7 Platformer, 27 Point and Click, 4 Racing, 13 Roguelike, 9 RPG, 1 Shooter, 10 Sport, 11 Stealth, 12 Strategy, 16 Story/Novel, 18 Survival, 19 User Creation.

**Themes**: 71 Abstract, 54 Ancient Greece, 60 Asian, 61 Cartoon, 50 Criminal, 56 Detective, 62 Fantasy, 63 Futuristic, 64 Horror, 74 Jungle & Ruins, 65 Medieval, 98 Paranormal, 66 Pirate, 67 Post-Apocalypse, 68 Real World, 97 Snowscape, 57 Spy, 69 Steampunk, 78 Superhero, 72 Underworld, 75 Urban & City, 104 Viking, 73 War & Army, 70 Western, 59 Wholesome.

**Age rating**: 28 ESRB E, 33 ESRB E10+, 32 ESRB T, 35 ESRB M, 36 PEGI 3, 37 PEGI 7, 38 PEGI 12, 39 PEGI 16, 45 PEGI 18.

**Game aesthetic**: 20 2D Art, 22 3D Realistic, 21 3D Stylized, 24 Low Poly, 25 Retro.

**Camera**: 40 First Person, 42 Isometric/Grid, 44 Side View, 41 Third Person, 43 Top Down.

**UI Elements (screen-level; links add `set=1`)**: 120 3D Space, 122 Diegetic, 132 Icons, 129 Image Grid, 133 List Menu, 130 Radial Menu, 128 Scroll Right, 127 Side Menu, 131 Tabs, 125 Tile Menu, 136 Tooltip.

**UI Style**: 109 Flat Styles (Combined), 102 Skeuomorphic Styles, 105 Art & Vector, 100 Flat, 101 Flat 2.0, 108 Flat-Minimalist, 107 Flat-Textured, 106 Hand-Painted, 103 Pixel.

**Patterns & Shapes**: 141 Art Deco, 152 Barcode & Tag, 154 Blueprint/Chart, 155 Border Pattern, 151 Circles, 146 Gothic, 145 Halftone, 164 Memphis, 168 Nature, 148 Nordic/Celtic, 143 Ornate, 157 Runes, 123 Skew & Wonk, 150 Stripes, 156 Tiled Backdrop, 121 Tilted, 144 Tribal, 142 Wavy Freehand.

**Materials & Textures**: 175 Book & Folio, 169 Brush Stroke, 170 Distress, 171 Glowing Edges, 166 Grain/Noise, 163 Grunge Brush, 176 Linen & Textile, 162 Metal Border, 160 Paper, 149 Pen & Pencil, 165 Scanline/Grid, 172 Splat, 167 Stone, 161 Wood.

**Animation / Transitions (video tags)**:
* Transitions: 220 Menu Navigation, 224 Camera Pan, 226 Cascade, 230 Fade, 235 Morph, 240 Phase In & Out, 225 Pop Up & Out, 221 Screen Wipes, 223 Sequence/Intro, 233 Sideways Slide, 239 Vertical Slide
* Looping animations: 231 Backdrop, 222 Panel Outline, 238 Nav Cursor, 234 VFX/Particles, 229 Flicker & Distort, 236 Parallax
* The "All Transitions" link is literally `index.php?set=1&tag=X` **[?]**: a site bug, or a special token.

The mobile filter modal also uses group ids (`data-groupid`): 2 Aesthetic, 3 Camera, 6 UI Style, 8 Patterns, 9 Materials, 13 Looping Animations. These are UI only.

**Screen categories (`scrn`)**: 180 ids were extracted. Full list in `raw/screens_inv_dec.html`. Excerpt:
* 1 Title Screen, 2 Mode & Screen Select, 3 Loading Screen
* 21 All Settings Options, 26 Settings Menu
* 41 Character Select, 44 Pause, 51 Failure & Game Over, 52 Level Complete
* 64 Skill Tree, 71 Inventory: Browse, 91 Area Map
* 133 Player Vitals, 135 Minimap, 163 Waypoints and Markers, 165 Compass, 168 Weapon Wheel, 170 All Weapon Reticles
* 902 All Modals & Popups, plus groups 901, 903–907

Several labels repeat (e.g. "Browse" appears for 71, 85 and 89) because they are sub-items of different parents (Inventory / Shop / ...). The parent comes from the sidebar's nesting (`.screenmenu_sub`). The page `<title>` shows the full name, e.g. "Inventory: Browse | Game UI Database 2.0".

### 3.4 Colour (`hex`) **[partly I]**
Format `hex=A-B-C[-D]`:
* `A` = a 6-digit hex code (exact-colour search, e.g. `ff0000-1-0`), or a colour id:
  1 Red, 2 Amber, 3 Bronze, 4 Orange, 5 Yellow, 6 Lime, 7 Green, 8 Teal, 9 Aqua, 10 Blue, 11 Purple, 12 Magenta, 13 Pink, 31 All Warm Hues, 32 All Cool Hues. **[V: from links]**
* `B` = shade group id when `A` is a colour id:
  1 Neon, 2 Pure, 3 Deep, 4 Bright Pastel, 5 Light Pastel, 10 Dark, 11 Dull, 17 Dullest. **[V: from link labels and the `tooltip_getColourInfo` JSON]** The full list is unknown.
* `C` = accent flag: `1` = colour must be an *accent* colour. `0` and `2` = any. **[I]**: `1-1-0` and `1-1-2` both = 1,140; `1-1-1` = 855. In the inspector, links to non-accent colours use `0` and links to accent colours use `1`.
* `D` = optional, meaning unknown **[?]**. `1-1-0-0` = 1,140 (same as `1-1-0`). `1-0-0-0` = 0.
* The colour picker builds `hex=<rrggbb>-1-2` (exact) or `hex=<colourID>-<groupID>-0-0` (group), after calling `tooltip_getColourInfo.php` (section 6).

### 3.5 `vid=1` **[I]**
`set=1&vid=1` still reports 79,940 screens (same as `set=1`). At `curr=2550`, 22 of the 50 items were videos, which matches 2,572 videos sorted first and then images. So `vid=1` = "video first" toggle (`.videofirst` checkbox), not a videos-only filter. The home link "2,572 Videos" points at this URL. No videos-only filter was found **[?]**. Videos can be told apart per item: `href` ends with `.mp4`, or the anchor has the class `videoclass`.

### 3.6 Page payload: what to parse **[V]**
The full page is about 470–580 KB. About 90% of it is the filter menus and CSS repeated on every page. Key fields:
* Total count: `var totalimages = '1280';` (also `SHOWING <span>1,280 SCREENS</span>` / `SHOWING 2,002 GAMES`)
* Items rendered so far: `var currScreen = '50';`
* Pagination query string: `var pageProperties = '&scrn=71&set=1';`
* **Games grid item (`set=0`):**
  ```html
  <div class="customGrid ..."><div class="card galleryGrid gameGrid">
    <a class="clickItem" href="gameData.php?id=1030"> ...
      <img class="galleryimg galleryimg_game card-img-top" data-src="https://www.gameuidatabase.com/uploads/logo/DRIVE_Logo_06222021-120148.jpg" ...>
    ... <p class="card-text">#DRIVE</p></a>
    <input class="imagecheck" type="checkbox" name="game[]" value="1030">
  ```
* **Screen item (`set=1`):**
  ```html
  <div data-id="243" class="lazyload customScreenGrid ... portfolio-item tnScreen">   <!-- data-id = gameID -->
    <a data-imageindex="1" data-title="<a href='gameData.php?id=243'>A Short Hike</a>" id="5372" data-imageid="5372"
       data-size="1920x1080" class="galleryimage ..." data-thumb="https://www.gameuidatabase.com/uploads/A-Short-Hike07112020-075207-95146_thumb.jpg"
       data-customthumb="" href="https://www.gameuidatabase.com/uploads/A-Short-Hike07112020-075207-95146.jpg">
    ... <button ... data-url="gameData.php?id=243" class="btn btn-small button_gamedata">A Short Hike</button>
  ```
  Video items also have `data-video="…/uploads/video/<name>"` on the wrapper, `data-timestamp="14.820781"` (poster time) and the class `videoclass`. Their `href` is the `.mp4`, and `data-thumb` is `…/uploads/video/<name>_<timestamp>_thumb.jpg` (note the double slash `//uploads` the site emits).
* Screen-type labels per image are **not** in the `index.php` list items. They are in `gameData.php` (`data-title="Title Screen, Mode & Screen Select "`) and in `inspector.php`.

---

## 4. Pagination / infinite scroll **[V]**

The JS loads more once the user scrolls within 100 px of the bottom:
```js
$.ajax({ url: "queryScreens.php?" + pageProperties + "&curr=" + currScreen, success: r => $("#gallery").append(r) })
```
**Example (same for games and screens):**
```
GET https://www.gameuidatabase.com/queryScreens.php?&set=0&curr=50
GET https://www.gameuidatabase.com/queryScreens.php?&scrn=71&set=1&tag=9&curr=50
```
* `curr` = offset (number of items already shown). **Page size is 50** (fixed; no page-size param was found).
* The response is an HTML fragment (text/html, about 50 KB for games, about 76–80 KB for screens). It contains the same item markup as section 3.6 plus a trailing `<script>` with `var currScreen = '100';` (the next offset).
* The fragment does **not** contain the total. Get it from the first full page (`var totalimages`).
* The end of the list: `set=0&curr=2000` → 2 items, `currScreen='2002'`. `curr=2050` → 0 items (about 4 KB of boilerplate script).
* **`curr=0` → HTTP 500, empty body.** Page 1 must come from `/?<params>` (the full page), or you could try `curr` values between 1 and 49 (not tested).
* Works from curl with a Chrome UA, without cookies, Referer or `X-Requested-With`.
* The JS also does `history.replaceState(... &scroll=<currScreen>)`. That is cosmetic.

---

## 5. Game detail, lightbox and images

### 5.1 Game page **[V]**
`GET https://www.gameuidatabase.com/gameData.php?id=534` → about 488 KB server-rendered HTML. Title: `Hades | Game UI Database`. Works via curl with a Chrome UA.

Header fields in the HTML:
* name
* contributor link ("Contributor: Travis Luckenbaugh" → x.com)
* series link `index.php?series=167&plat=0&sort=2`
* platform link `index.php?plat=1`
* year `2018`
* tag badges as `onclick="window.location.href='index.php?tag=80&plat=1'"` (80 Gamepad, 86 Switch/WiiU, 92 Widescreen, 15 Action, 13 Roguelike, 20 2D Art, 43 Top-Down, 54 Ancient Greece, 72 Underworld, plus UI-style badges)
* external links: Google "official website" search, YouTube soundtrack/playthrough searches, an embedded YouTube "raw footage" iframe
* a "RELATED TITLES" list (`gameData.php?id=`)
* a colour bar (`.hexSquare_Bar[data-hex=...]`)

**Warning [V]:** the page's `<script type="application/ld+json">` (`@type: VideoGame`) is a **hard-coded block for "Piece by Piece"** (dev Gamkat, publisher No More Robots). It appears on every page checked (home, list, Hades). Do not trust it. No developer or publisher data was seen elsewhere on the game page.

Tabs:
| Tab | How loaded | Request |
|---|---|---|
| OVERVIEW | server-rendered | (in page). Grouped by headings: "Title and Settings", "Modals and Text", "Game States", "Stats and Resources", "Information & Extras", "HUD and Overlays". 53 images for Hades. |
| HUD & GAMEPLAY | `.load()` on first click | `GET /gameData_HUD.php?id=534&t=` → about 27 KB fragment. Items are grouped by HUD category (`<h4 id="ux_139">Collection Counters</h4>`, ...). Each item links the full screenshot but shows a **cropped HUD-element thumbnail** `…//uploads/uxthumbs/Hades_26888.jpg`. |
| MENU FLOW & ANIMATION | `.load()` on first click (tab hidden when the game has no videos) | `GET /gameData_video.php?id=75&t=` → about 59 KB fragment with `.mp4` items (31 for A Hat in Time) |
| VIDEO FOOTAGE (RAW) | inline YouTube iframe | `youtube-nocookie.com/embed/<id>` |

Overview item markup:
```html
<a data-url="index.php?scrn=19649" data-imageindex="0" data-title="Title Screen, Mode &amp; Screen Select "
   data-imageid="19649" data-size="1920x1080" data-thumb="https://www.gameuidatabase.com/uploads/Hades01242021-120214-69013_thumb.jpg"
   class="galleryimage ..." href="https://www.gameuidatabase.com/uploads/Hades01242021-120214-69013.jpg">
...<button ... data-url="index.php?scrn=1" class="btn btn-small uxbtn">Title Screen</button><button ... data-url="index.php?scrn=2" ...>Mode &amp; Screen Select</button>
```
(`data-url="index.php?scrn=<imageID>"` looks like a site bug or legacy field. It holds the imageID, not a screen category.)

`queryGameScreens.php?&set=0&id=<gameID>` is referenced in the games-grid JS (`.loadGameGridContent`), but curl got **404 "File not found."**. curl did not send the `gameID=` data param jQuery would append, so the file is probably dead **[I]**. `series.php` (linked "Show All Series") also returned **404** **[V]**.

### 5.2 Lightbox and inspector **[V]**
Clicking a thumbnail opens a client-side lightbox built from the DOM (`imageGallery[galleryID] = [{imageID, URL, thumb, width, height, video, caption, annotations, timestamp}]`). No request is made except the **full-resolution image** (plus neighbouring images prefetched). The URL becomes `gameData.php?id=534&autoload=19649` through `history.replaceState`. This is the shareable deep link to a single screen. There is no separate screen-detail page **[V]**.

Toggling the **Image Inspector** (the button `#guidbGallery_toggle`; the URL gets `&inspector=1`) fires:
```
GET /galleryscript/inspector_OCR.php?id=19649&w=1920&h=1080     (needs X-Requested-With: XMLHttpRequest, see below)
GET /galleryscript/inspector.php?id=19649                         (jQuery cache:false appends &_=<ts> in some code paths)
```
* `inspector.php` → about 18 KB HTML fragment containing:
  * PALETTE: `div.hexSquare_Bar` with `data-hex`, `data-colourid`, `data-groupid`, `data-hexColourName`, `data-hexGroupName`, `data-accent`, `data-percent`, and an HSB tooltip
  * colour links `index.php?hex=9-17-0&set=1`
  * COLOUR HARMONIES ("This is a **Near-Tetradic** Palette")
  * VISUAL PROPERTIES (tag links, e.g. `index.php?tag=133&set=1` "These menu elements are arranged in a list")
  * SCREEN TYPES (`index.php?scrn=1` Title Screen + description, `scrn=2`, ...)
  * TEXT (all OCR words: "HADES PLAY OPTIONS CROSS-SAVES SUPERGIANT GAMES")

  This is the richest per-image metadata source. It works via curl with a Chrome UA and no extra headers.
* `inspector_OCR.php` → about 3.5 KB of `div.searchHighlight` elements, one per OCR word. Each has `data-word`, `data-scale` (font size as % of image height), box `left/top/width/height` in %, and a tooltip with the approximate px size at 1080p/1440p/4K.
  * **Without `X-Requested-With: XMLHttpRequest` it returns 302 → `../404.html`.**
  * With the header → 200. **[V]**
* For videos, the inspector loads an iframe: `GET /videoInspectorPlayer_videojs.php?imageID=79369` → about 12 KB HTML video.js player with `<source src="…/uploads/video/A-Hat-in-Time07202024-111452-1495.mp4#t=0.1" type="video/mp4">`. **[V]**
* Keyboard shortcuts in the lightbox: ←/→, Esc, `u`/`l` (easter-egg "audience" visualiser).

### 5.3 Image / asset URL patterns **[V]**
All are served from `https://www.gameuidatabase.com/uploads/...` through the Cloudflare cache (`cf-cache-status: HIT`). They return 200 to curl **even with a non-browser UA and no Referer** (no hotlink protection seen).

| Asset | Pattern | Example / size |
|---|---|---|
| Screenshot full-res | `/uploads/<Game-Name><MMDDYYYY>-<HHMMSS>-<rand>.jpg` | `/uploads/Hades01242021-120214-69013.jpg` (277 KB, 1920×1080) |
| Screenshot thumb | same + `_thumb.jpg` | `/uploads/Hades01242021-120214-69013_thumb.jpg` (17 KB) |
| HUD-element crop thumb | `/uploads/uxthumbs/<GameName>_<id>.jpg` | `/uploads/uxthumbs/Hades_26888.jpg` (12 KB) |
| Video | `/uploads/video/<Game-Name><MMDDYYYY>-<HHMMSS>-<rand>.mp4` | `/uploads/video/A-Hat-in-Time07202024-111452-1495.mp4` (27.9 MB) |
| Video poster | `/uploads/video/<base>_<timestamp>_thumb.jpg` (when the item has `data-timestamp`), otherwise `<base>_thumb.jpg` | `…-1495_14.820781_thumb.jpg` |
| Game logo / cover | `/uploads/logo/<GameNameNoSpaces>_Logo_<MMDDYYYY>-<HHMMSS>.jpg` | `/uploads/logo/Hades_Logo_01242021-122446.jpg` (apostrophes encoded as `039`, e.g. `Queen039sDomain`) |
| Glossary / feature art | `/uploads/glossary/image_<MMDDYYYY>-<HHMMSS>_<n>.jpg` | home carousel |
| Filter badges | `/badges/<group>_<name>.svg` | `badges/genre_RPG.svg` |

Filenames contain upload timestamps and random suffixes, so they **cannot be derived from imageID**. They must be scraped from `href` / `data-thumb`. Width and height come from `data-size="1920x1080"`.

---

## 6. Other endpoints

| Endpoint | Method / params | Response | Notes |
|---|---|---|---|
| `tooltip_getColourInfo.php?hex=840401` | GET | **JSON** `{"hex":"840401","hue":1,"saturation":99,"brightness":52,"colourName":"Red (Dark)","hexColourID":1,"hexGroupID":10}` | **[V]** Maps any hex to (colourID, groupID) for the `hex=` filter. Fired when the colour picker is released. |
| `tooltip_coloursAJAX.php?id=<imageID>` | GET, **needs `X-Requested-With`** (else a 4-byte empty body) | HTML palette squares (`data-hex`, `data-colourID`, `data-groupID`, `title` with name/HSB/%) | **[V]** Hex context menu on list thumbnails. |
| `search_default.php` | GET | HTML suggestions | **[V]** |
| `special_multiplat.php` | GET | full page "Multiplatform Games" (63 `gameData.php` links, e.g. "Switch Version", "iPhone Version") | **[V]** Links a game to its other-platform entries. |
| `about.php` | GET | static | |
| `queryGameScreens.php`, `series.php` | — | 404 | dead **[I]** |

---

## 7. Views, sorting, random, new additions

* **Games ↔ Screens toggle [V]:** `.toggleTab` links swap `set=0` ("Group Results by Game") and `set=1` ("Show Individual Screens"). It is a full page navigation.
* **Video-first toggle [V/I]:** the `.videofirst` checkbox toggles `&vid=1` / `&vid=0` (section 3.5).
* **Sort [I]:** the dropdown "Sort by Recently Added / Z-A / Release Date (Newest) / Release Date (Oldest) / Meta Score" maps to `sort=1/3/2/4/5`. The default is A-Z.
  * "New additions" = `sort=1` (home "Browse All Games" = `index.php?sort=1`, "Browse All Screens" = `index.php?set=1&sort=1`, "Browse All Videos" = `index.php?&set=1&vid=1&sort=1`).
* **Random [V: not found]:** there is no random endpoint. The only `Math.random()` uses are cosmetic (it picks a random gallery image for the page header).
* **Release-year filter [V: not found]:** there is no year filter, only year sorting. The year is shown on game pages and in search results.
* **Series [V]:** `index.php?set=0&series=167` → 2 games.

---

## 8. Login / account / favourites / collections
* **No login, registration, account, favourites or collection endpoints** were found in the navigation or JS **[V]** ("Collection" strings refer to screen categories such as "View Collection" scrn 60).
* Leftovers: `.navbar-login` CSS, a "Moodboard Modal" CSS block (`#tabs_mbsave`), a `#guidbGallery_moodboard` `data-image` attribute set in the lightbox JS, and hidden `input.imagecheck name="game[]"` checkboxes on the games grid. These look like a disabled or unfinished moodboard / multi-select feature. No endpoint for them was observed **[I]**.
* The `PHPSESSID` session cookie exists, but no endpoint needed it.

---

## 9. Running outside the browser: requirements & anti-bot

| Request | curl UA `curl/8.0` | curl with Chrome UA, no cookies | Extra headers needed |
|---|---|---|---|
| `GET /` and `GET /?set=1&scrn=71&tag=9` | 403 challenge | **200** | none |
| `GET /index.php?<anything>` | 403 | **403 `cf-mitigated: challenge`** (twice, deterministic) | needs `cf_clearance` (a real browser solving the Turnstile managed challenge) |
| `GET /index.php` (no query) | — | 200 | none |
| `gameData.php?id=534` | — | 200 | none |
| `queryScreens.php?...&curr=50` | 403 | 200 | none |
| `search.php?t=Hades` | 403 | 200 | none |
| `galleryscript/inspector.php?id=` | — | 200 | none |
| `galleryscript/inspector_OCR.php` | — | 302→404 | `X-Requested-With: XMLHttpRequest` |
| `tooltip_coloursAJAX.php` | — | empty | `X-Requested-With: XMLHttpRequest` |
| `/uploads/**` images/videos | 200 | 200 | none |

* Even in the real browser, the first visit to `index.php?set=0` got a **Cloudflare managed challenge** ("Performing security verification"). It cleared automatically after about 10 s and set `cf_clearance` (HttpOnly, 1-year expiry).
* **Rate limiting [V]:** one in-browser `fetch()` of `index.php?...tag=9,15`, made right after another page fetch (redirect chain within about 1 s), returned **HTTP 429**. Later requests spaced at least 1 s apart did not. Recommendation: at most 1 request/s, aggressive caching, and backoff on 429/403.
* No CSRF tokens, API keys or signed URLs anywhere. Responses send `Cache-Control: no-store` (dynamic PHP), while `/uploads` is CDN-cached.
* **Fragility:** "Chrome UA + `/` instead of `/index.php`" is a WAF-rule quirk, not a contract. The Cloudflare rules (bot fight mode / managed challenge on `index.php?*`) could close it at any time. Combined with robots.txt disallowing `Claude-User` / `ClaudeBot` and the AI-use notice in the footer, **the MCP should not rely on spoofing a browser UA long-term**.
  * Ask the site creator for one of: an allow-listed User-Agent or token header with a Cloudflare WAF skip rule, a JSON export, or a lightweight API.
  * Document their written approval alongside the code.

---

## 10. Suggested MCP mapping (based on the above)

| MCP tool | Upstream call(s) |
|---|---|
| `search(query)` | `search.php?t=<q>` → parse `div.search_result` (games, series, screen types, filters, hex) |
| `browse_games(filters, sort, offset)` | page 1: `/?set=0&<filters>&sort=<s>` (total from `var totalimages`). Later pages: `queryScreens.php?&set=0&<filters>&curr=<offset>` |
| `browse_screens(scrn, tags[], plat, hex, text, sort, video_first, offset)` | same with `set=1`. Tags comma-joined and sorted ascending. A single `scrn`. |
| `get_game(id)` | `gameData.php?id=` (+ `gameData_HUD.php?id=&t=`, `gameData_video.php?id=&t=` on demand) |
| `get_screen(imageID)` | `galleryscript/inspector.php?id=` (+ optional `inspector_OCR.php` with the XHR header). The image/thumbnail URLs must come from the list or game page where the image appeared (there is no imageID → URL endpoint) **[?]** |
| `list_filters()` | static taxonomy (section 3.3), refreshed occasionally from any list page's filter menus |
| `colour_lookup(hex)` | `tooltip_getColourInfo.php?hex=` (JSON) |

---

## 11. Open questions
1. Is there any endpoint that resolves `imageID` → image URL / game without knowing the game? `inspector.php` gives screen types, tags and text, but **contains no `gameData.php` link and no `/uploads/` URL [V]**. An MCP therefore has to carry `(imageID, gameID, url, thumb)` from the listing that produced the item.
2. The meaning of the 4th `hex` field and the full shade-group id list (1–17?).
3. Is there a videos-only filter? `vid=1` only reorders.
4. Do `sort=2..5` work in both `set=0` and `set=1`? (The ids come from links; only `sort=1` was exercised indirectly.)
5. Does `queryScreens.php` accept `curr` between 1 and 49 (an arbitrary offset)? `curr=0` gives a 500.
6. Is the `index.php?*` challenge rule plus the 429 limit tuned per IP? What sustained rate is acceptable to the owner?
7. What is `tag=X` ("All Transitions")? Is it a special-case server-side token?
8. Moodboard / `game[]` multi-select: is it a dead feature, or gated behind something not visible?
