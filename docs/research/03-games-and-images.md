# gameuidatabase.com: game-level and image-level data

Research date: 2026-11-20. About 47 HTTP requests in total, all plain HTTP with no browser.
Raw downloads are in `C:\Users\GUILHE~1\AppData\Local\Temp\claude\21339d0bc264756f\855a861f-c3d0-4443-b830-c414165e24fc\scratchpad\research\raw-games` and parsing scripts in `C:\Users\GUILHE~1\AppData\Local\Temp\claude\21339d0bc264756f\855a861f-c3d0-4443-b830-c414165e24fc\scratchpad\research\scripts`.

Labels used below:
- **[V]** verified by a request or by reading saved HTML.
- **[G]** a guess or inference.
- **[S]** true for the 3 sampled games, not proven site-wide.

Sampled games: Hades (`id=534`, 2018), Queen's Domain (`id=2600`, 2026) and Marvel's Wolverine (`id=2592`, 2026, has videos).

---

## 0. Access constraints (read first)

| Request | Client | Result |
|---|---|---|
| `/`, `index.php` (no params), `about.php` | curl, UA `Mozilla/5.0 (research; approved)` | 200 [V] |
| `gameData.php?id=N`, `gameData_HUD.php`, `gameData_video.php`, `search.php`, `search_default.php`, `galleryscript/inspector.php`, `videoInspectorPlayer_videojs.php` | curl, same UA | 200 [V] |
| `index.php?set=1`, `index.php?set=0`, `index.php?scrn=1`, `index.php?&set=1&vid=1&sort=1` (all browse/filter views) | curl, custom UA **and** Chrome UA | **403, `cf-mitigated: challenge`** (Cloudflare "Just a moment...") [V] |
| `uploads/*.jpg` (full, `_thumb`, logo, uxthumbs) | curl default UA, no referer; also a foreign referer | 200, so no hotlink protection [V] |
| `uploads/video/*.mp4` and `*_thumb.mp4` | curl **default** UA (with or without referer) | **403** [V] |
| `uploads/video/*.mp4` | curl with Chrome UA (no referer, or a foreign referer) | 206/200 [V] |
| `uploads/video/*.mp4` | ffprobe with Chrome UA via `-user_agent` | **403** [V] (so this is more than a UA string check, possibly client fingerprinting) |
| `gameData.php?id=2600` **and** a `_thumb.jpg` | Python `urllib` (default `Python-urllib` UA) | **403** (page: `cf-mitigated: challenge`) [V]. This test changed the client and the UA string at once, so it does not show which one Cloudflare keys on. |

Takeaways:
- Cloudflare bot rules decide by client or UA, and the rules differ per path. Every result above was checked with Git Bash curl only, apart from the two ffprobe/urllib rows. **Whether the MCP's real HTTP client (Node fetch/undici, httpx, ...) gets through is untested.** [V for what was tested, open otherwise]
- **Policy signals on the site:**
  - `robots.txt` (Cloudflare-managed) has `User-agent: *` / `Allow: /` with `Content-Signal: search=yes,ai-train=no,use=reference`. It sets no `ai-input` value. It disallows `ClaudeBot`, `Claude-User`, `Claude-Web`, `anthropic-ai`, `ChatGPT-User`, `Perplexity-User`, `FirecrawlAgent` and many others.
  - The page footer says: "All content present on this website is explicitly prohibited from being employed in any manner pertaining to AI asset generation, machine learning or cryptocurrency initiatives."

  The user reports the creator approved this project. Even so, the right design is to **ask the creator for an allowlisted UA/token or an export/API**, not to spoof a browser UA. [V for the signals; the recommendation is ours]

---

## 1. Game pages

**URL:** `https://www.gameuidatabase.com/gameData.php?id=<gameId>` [V]
- Game IDs are integers and are **not dense**: they reach at least 2605 against 2,002 published games.
- Some titles exist as separate entries per platform or control scheme, e.g. "Death's Door (Gamepad)" and "Death's Door (PC)".
- Page size is about 380–490 KB of HTML. Most of it is shared CSS and JS; the game data is server-rendered HTML with no JSON payload.

### Metadata available per game and where it lives

| Field | Where in the HTML | Notes |
|---|---|---|
| Title | `<title>{Title} \| Game UI Database</title>`, `og:title`, `#headerContent span.heading3` | HTML-escaped (`&#039;`) [V] |
| Platform group | `#headerContent a[href^="index.php?plat="]`, e.g. `plat=1` "Console & PC" | Menu also has Mobile & Tablet, Retro Handheld, VR, Playdate (plat 2–5?) [V for plat=1; G for the others' numbers] |
| Year | `#headerContent span.font_roboto_header_lg` after the `.dot`, e.g. `2026` | **Year only**, no full date [V] |
| Series | `a[href^="index.php?series=<id>"]` with text "Hades series" | Only when the game has a series [V] |
| Contributor | "Contributor: <b>Name</b>" in the header | Optional (Hades has one, the other two don't) [V] |
| Tags/badges | `.gamedata_badgecontainer .newFilterBadge` with `onclick="window.location.href='index.php?tag=<tagId>[&plat=N]'"`, an icon `badges/*.svg` and a text label | Category is coded by class: `badge_5` = controls/display/platform (Gamepad, Widescreen, Xbox, Playstation, Switch/WiiU), `badge_1` = genre (Action, Roguelike), `badge_2` = aesthetic (Low Poly, 2D Art, 3D Stylized), `badge_3` = camera (First Person, Top-Down, Third Person), `badge_4` = theme (Fantasy, Ancient Greece, Underworld), `badge_6` = UI style (Skeuomorphic, Flat 2.0, Hand Drawn/Painted). Classes were read from all 3 pages [V], but the mapping is only consistent across these 3 [S] |
| Age rating | Image-only badge, e.g. `<img src="badges/ESRB/ESRB_3.svg" onclick="...index.php?tag=32">` | No text label, so text scraping misses it. Optional [V] |
| Header/hero image | `#GameDataHeader` inline `background-image: url('.../uploads/<Slug><MMDDYYYY>-<HHMMSS>-<rand>.jpg')` | Is a full screenshot [V] |
| Logo / cover card | `uploads/logo/<SlugNoSpaces>_Logo_<MMDDYYYY>-<HHMMSS>.jpg`, 400x200 JPEG, about 43 KB | Seen on the homepage, related titles and search results, not in the game page header [V] |
| YouTube footage | `#content_youtube iframe[src^="https://www.youtube-nocookie.com/embed/<videoId>"]` | e.g. Hades `CuxhFFCJzIU` [V] |
| Related titles | "RELATED TITLES" carousel: `a.clickItem[href="gameData.php?id=N"]` plus `p.card-text` name and logo | About 15 per game [V] |
| Screenshot count | **Not displayed.** Count the unique `data-imageid` values on the page | [V] |
| "Official website" | Only a `google.com/search?q=<Title> game Official Website&btnI` link | Not real data [V] |

**Not available anywhere on the page [V]:** developer, publisher, full release date, description or summary, and a per-game screenshot count.
- The page does contain a `<script type="application/ld+json">` VideoGame block, but it is a **static stale template**. It says "Piece by Piece / Gamkat / No More Robots / 2026-03-11" on the homepage and on all 3 game pages.
- `<link rel=canonical>` and the meta description are site-wide too.

### Game lookup
- **`search.php?t=<query>`** is the only lookup verified to work over plain HTTP. It returns an HTML fragment of `.search_result` rows [V]:
  - **Text match in screenshots:** `index.php?text=hades&set=1` with "29 RESULTS". This link leads to a challenged page.
  - **Game:** `gameData.php?id=534`, plus logo URL, year, and an optional `a.youtube_icon[href=youtube watch URL]`.
  - **Series:** `index.php?series=167`, labelled "SERIES" (challenged).
- `search_default.php` returns the default category menu, not a game list [V].
- **No working full game list over plain HTTP:**
  - `index.php?set=0` is challenged.
  - `series.php` returns 404 to curl.
  - `sitemap.xml` returns 404.
  - The homepage only links 52 unique games (Daily Updates, New & Featured, New Releases, Discover, Now With Video). [V]

---

## 2. How a game's screenshots are listed

All screenshots are in the game page HTML. There is no pagination and no JSON endpoint [V for 3 games; S for whether this holds for very large games].

**Overview tab (`#content_main`):**
- One `.gallery[data-id="0"]` holds `<h4 class="gamedata_category">` section headers. Examples are Title and Settings, Modals and Text, Game States, Stats and Resources, Information & Extras, Content Creation, Ingame Menus & Interactions, and HUD and Overlays.
- Each header is followed by `.portfolio-item[data-id="<gameId>"]` cards. Each card contains this anchor:

```html
<a data-url="index.php?scrn=107372"     <!-- = imageId; this URL is challenged and looks like a bug or legacy -->
   data-timestamp=""                     <!-- videos: seconds offset, e.g. "14.338" -->
   data-imageindex="1"                   <!-- position within the gallery -->
   data-title="Load/Save "               <!-- comma-joined screen-type names; videos prefixed with <span ...>VIDEO: </span> -->
   data-imageid="107372"                 <!-- global image ID -->
   data-size="1920x1080"                 <!-- full-size WxH -->
   data-thumb="https://www.gameuidatabase.com/uploads/Queen039s-Domain11132026-010300-82252_thumb.jpg"
   class="galleryimage chosen-single [videoclass]"
   href="https://www.gameuidatabase.com/uploads/Queen039s-Domain11132026-010300-82252.jpg">
```

- Each card has screen-type buttons: `<button class="uxbtn" data-url="index.php?scrn=<screenTypeId>">Title Screen</button>`. These give the screen-type ID and name and are a better source than splitting `data-title`. [V]
- Duplicates: Wolverine had 76 anchors but 73 unique image IDs, so one image can appear under several sections. **Dedupe by `data-imageid` and treat section as multi-valued.** [V]
- Counts: Hades has 50 unique items, Queen's Domain 32, Wolverine 73 (61 unique stills + 12 unique videos, from 76 anchors including 15 video anchors). [V]

**HUD & Gameplay tab (lazy):**
- Loaded from `gameData_HUD.php?id=<gameId>&t=`, an HTML fragment of about 16–28 KB. [V]
- It is grouped by HUD element. Each group has an `h4 id="ux_<screenTypeId>"` header, e.g. Player Vitals, Compass, Collection Counters.
- Each card has the same anchor attributes with an empty `data-title`. Its `<img>` shows a **zoomed crop of the HUD element** (checked visually: the Hades crop shows only the collection-counter column): `https://www.gameuidatabase.com//uploads/uxthumbs/<Slug>_<cropId>.jpg`, 500x281, about 12 KB. Note the double slash in that URL.
- In both samples, every HUD image ID was also on the main page. So the fragment only adds the element grouping and the crops. [V]

**Menu Flow & Animation tab:**
- `gameData_video.php?id=<id>&t=` returned an empty "Menu Navigation" shell (258 bytes) for Hades and Queen's Domain. The tab is `display:none` unless the page has a video item. [V]
- Not fetched for Wolverine, which has videos, so its contents for video games are **unknown**.

**Per-screenshot detail (`galleryscript/inspector.php?id=<imageId>`):**
- Returns an HTML fragment of about 19 KB, served by the lightbox's "inspector" panel. It was fetched for one still image only (19649), never for a video ID [S]. It contains:
  - **Palette:** `data-hex`, `data-percent`, `data-hexColourName`, `data-hexGroupName`, `data-colourid`, `data-groupid`, `data-accent`, with links `index.php?hex=<c>-<g>-<accent>&set=1`.
  - **Colour harmony label**, e.g. "Near-Tetradic".
  - **Visual properties**, e.g. "arranged in a list", with `index.php?tag=133&set=1`.
  - **Screen types**, each with a description, e.g. "Title Screen: A small menu or button prompt, placed alongside the game's logo."
  - **OCR text** of the screen, e.g. HADES / PLAY / OPTIONS / CROSS-SAVES / SUPERGIANT / GAMES.
- It contains **no game ID or title**: 0 occurrences of `gameData` [V].

**Other per-image endpoints:**
- `galleryscript/inspector_OCR.php?id=&w=&h=` returned 302 to `../404.html` from curl. It may need the session cookie or referer. [V for the 302; G for the cause]
- `tooltip_coloursAJAX.php?id=<imageId>` returned 4 bytes. [V]

---

## 3. Image and video URL patterns

| Asset | Pattern | Format and size seen |
|---|---|---|
| Full screenshot | `https://www.gameuidatabase.com/uploads/<Slug><MMDDYYYY>-<HHMMSS>-<5-digit rand>.jpg` | JPEG 1920x1080. 277 KB (Hades, 2021), 1.10 MB (Queen's Domain, 2026) [V] |
| Thumbnail | Same path with `_thumb.jpg` (also given in `data-thumb`) | JPEG 500x281, about 17 KB [V] |
| Video | `https://www.gameuidatabase.com/uploads/video/<Slug><date>-<time>-<rand>.mp4` | MP4 (moov atom at start, so it can stream), H.264 1920x1080 at 59.94 fps, about 5.1 Mbps, plus AAC. 47 s and 31.3 MB for the sample [V] |
| Video poster | `uploads/video/..._thumb.jpg` | JPEG 533x300, about 35 KB [V] |
| Video hover preview | `uploads/video/..._thumb.mp4` | H.264 534x300, 3.0 s, 257 KB, no audio [V] |
| HUD element crop | `uploads/uxthumbs/<Slug>_<n>.jpg` | JPEG 500x281, about 12 KB [V] |
| Game logo card | `uploads/logo/<SlugNoSpaces>_Logo_<date>-<time>.jpg` | JPEG 400x200, about 43 KB [V] |

Slug rules [G, from examples]: an apostrophe becomes `039` (e.g. `Queen039s-Domain`) and spaces become `-` in screenshots but are removed in logos. The date and time are the upload timestamp.

Other format notes:
- **No WebP variant:** `.webp` returned 404. [V]
- **No GIF or WebM seen.** [S]
- **All images in the sample were 1920x1080**, but `data-size` exists per item, so expect other sizes, e.g. mobile portrait. [G]

Serving:
- **CDN:** Cloudflare in front of the origin. JPEG and MP4 responses carry `Cache-Control: max-age=14400` (4 h), `ETag`, `Last-Modified`, `Accept-Ranges: bytes`, and `cf-cache-status` of MISS or REVALIDATED. [V]
- **HTML** responses have `Cache-Control: no-store` and set `PHPSESSID`, but **no cookie is needed** for any of the 200 responses above. [V]
- **No hotlink protection** on JPEGs: no referer, the site's referer and a foreign referer all returned 200. [V]
- **MP4s are blocked for the curl default UA** whether or not a referer is sent. [V]

---

## 4. Permalinks and going from an image to its game

- **Working per-screenshot permalink:** `gameData.php?id=<gameId>&autoload=<imageId>` [V]
  - The server echoes `var autoload = "<imageId>"` into the page, and client JS clicks the matching `[data-imageID]` to open the lightbox.
  - The gallery JS builds these URLs with `currentURL + '&autoload=' + imageID`.
- **Broken permalink:** `index.php?scrn=<imageId>` (the cards' `data-url`) uses the same `scrn` parameter as screen-type filters and is Cloudflare-challenged. Don't use it. [V]
- **Video player:** `videoInspectorPlayer_videojs.php?imageID=<imageId>` returns a Video.js page whose `<source src>` is the full `.mp4` URL. Given only a video ID, this resolves its URL, but it has no game link either. [V]
- **Image to game:**
  - Verified only *from a game page*, where `.portfolio-item[data-id]` is the game ID.
  - `inspector.php` has no game link.
  - The filename slug is a heuristic that could feed `search.php`, but it is not an ID. [V/G]
  - **The MCP should record `gameId` with each image when it parses a game page.**

---

## 5. Scale

| Source | Games | Screens | Videos |
|---|---|---|---|
| Live homepage counters (`#gamesCount`/`#screensCount` `data-target`, nav "(2,002)" / "(79,940)") | **2,002** | **79,940** ("Screens & Videos") | **2,572** |
| `<meta name=description>` / og (stale) | "over 1,300" | "55,000 UI screenshots" | n/a |

[V] It is unclear whether 79,940 includes the 2,572 videos; the label "Browse 79,940 Screens & Videos" suggests it does [G]. The maximum image ID seen is about 107,391, so IDs are sparse or include deleted items [V/G]. Typical games have about 30–80 items [S].

---

## 6. Suggested MCP data flow (assuming access is allowlisted)

1. `search_games(q)`: call `search.php?t=q` and parse `.search_result a[href^=gameData.php]` into `{id, title, year, logo, youtube}`.
2. `get_game(id)`: fetch `gameData.php?id=id` and parse:
   - the header fields (§1);
   - every `a.galleryimage` into `{imageId, gameId, sections[], screenTypes[{id,name}], width, height, fullUrl, thumbUrl, isVideo, timestamp, permalink}`, deduped by `imageId`.

   Optionally add `gameData_HUD.php` for HUD-element grouping and crops.
3. `get_screenshot_details(imageId)`: call `galleryscript/inspector.php?id=` to get palette, harmony, properties, screen-type descriptions and OCR text.
4. Return `_thumb.jpg` (500x281, about 17 KB) by default and the full JPEG (0.3–1.1 MB) on request. For videos, return the poster JPG and URL rather than downloading 30 MB MP4s.

---

## 7. Open questions

1. **Will the creator allowlist a named UA or token, or provide an export/API?** This is needed because of robots.txt, the footer terms, Cloudflare challenges on `index.php?*`, and urllib/ffprobe being blocked.
2. Does the MCP runtime's HTTP client get 200 on `gameData.php` and JPEGs? Only curl was verified.
3. Is there any full game index reachable without a challenge? (`index.php?set=0` is challenged; `series.php` returns 404 to curl.)
4. What does `gameData_video.php` contain for a game that has videos (e.g. id 2592)?
5. Are game pages ever paginated or truncated for very large games? Non-1080p (mobile/retro) dimensions and GIFs have not been seen.
6. Why does `inspector_OCR.php` redirect to 404, and does it need the session cookie or referer? The OCR text is in `inspector.php` anyway.
7. The `plat=` and `tag=` ID-to-name tables: they could be built from the nav menu in any page's HTML, which is not yet parsed.
