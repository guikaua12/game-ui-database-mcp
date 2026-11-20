/**
 * The filter menus of the live homepage (`/`), parsed into the snapshot shape so they can
 * be overlaid on the bundled snapshot (overlay.ts). The homepage lists screen types (the
 * left sidebar `#screenmenu`, read once: the page repeats it) and the tag, platform and
 * colour-hue menus of the desktop navbar (`a.dropdown-item.submenu` + the `div` after it).
 * It does NOT list controls/display tags, sort orders, colour shades, `scrn=901` or the
 * screen types missing from every menu; those only come from the bundled snapshot.
 */
import { HTMLElement, parse } from "node-html-parser";
import { ParseError } from "../errors.js";
import { SITE_ORIGIN } from "../site/urls.js";
import { normalize } from "./taxonomy.js";
import type { SnapshotNode, TaxonomySnapshot } from "./types.js";

export const HOMEPAGE_URL = `${SITE_ORIGIN}/`;

/** What one homepage parse found: per dimension key, its menu tree. Plain JSON (cached as is). */
export interface HomepageMenus {
  /** When the page was fetched, ms since epoch. */
  fetchedAt: number;
  dimensions: { key: string; values: SnapshotNode[] }[];
}

/** Navbar submenu label -> dimension key and the URL pattern carrying a value's ID. */
const NAVBAR_MENUS: { label: string; key: string; id: RegExp }[] = [
  { label: "Platform", key: "platform", id: /[?&]plat=(\d+)/ },
  { label: "Genre", key: "genre", id: /[?&]tag=(\d+)/ },
  { label: "Game Aesthetic", key: "game_aesthetic", id: /[?&]tag=(\d+)/ },
  { label: "Camera", key: "camera", id: /[?&]tag=(\d+)/ },
  { label: "Theme", key: "theme", id: /[?&]tag=(\d+)/ },
  { label: "Age Rating", key: "age_rating", id: /[?&]tag=(\d+)/ },
  { label: "UI Style", key: "ui_style", id: /[?&]tag=(\d+)/ },
  { label: "Elements", key: "ui_elements", id: /[?&]tag=(\d+)/ },
  { label: "Shape & Pattern", key: "shape_pattern", id: /[?&]tag=(\d+)/ },
  { label: "Material & Texture", key: "material_texture", id: /[?&]tag=(\d+)/ },
  { label: "Transitions", key: "video_transition", id: /[?&]tag=(\d+)/ },
  { label: "Animations", key: "video_animation", id: /[?&]tag=(\d+)/ },
  { label: "Colour", key: "colour_hue", id: /[?&]hex=(\d+)-/ },
];

/** Every dimension a complete homepage parse covers. */
export const HOMEPAGE_DIMENSIONS = ["screen_type", ...NAVBAR_MENUS.map((m) => m.key)];

/**
 * A homepage parse is plausible when every menu dimension is there with at least this
 * share of the values the bundled snapshot has for it (anything less is a markup change,
 * a maintenance page or a partial response, and must not replace the menus for 7 days).
 */
const MIN_SHARE_OF_BUNDLED = 0.6;

/** Parse the homepage's filter menus. Throws `ParseError` when the menus are not there. */
export function parseHomepageMenus(html: string, fetchedAt: number, url = HOMEPAGE_URL): HomepageMenus {
  const root = parse(html);
  const dimensions: HomepageMenus["dimensions"] = [];

  const screenMenu = root.querySelector("#screenmenu");
  if (!screenMenu) throw new ParseError(url, "no screen-type menu (#screenmenu)");
  dimensions.push({ key: "screen_type", values: parseScreenMenu(screenMenu) });

  const seen = new Set<string>();
  for (const label of root.querySelectorAll("a.dropdown-item.submenu")) {
    const menu = NAVBAR_MENUS.find((m) => normalize(m.label) === normalize(text(label)));
    if (!menu || seen.has(menu.key)) continue; // a menu the taxonomy doesn't model
    const list = label.nextElementSibling;
    if (!list) continue;
    seen.add(menu.key);
    dimensions.push({ key: menu.key, values: parseNavbarMenu(list, menu.id) });
  }
  return { fetchedAt, dimensions };
}

/**
 * Throw `ParseError` unless every homepage dimension is present with a plausible number
 * of values compared with `bundled`.
 */
export function assertPlausible(menus: HomepageMenus, bundled: TaxonomySnapshot, url = HOMEPAGE_URL): void {
  const problems: string[] = [];
  for (const key of HOMEPAGE_DIMENSIONS) {
    const base = bundled.dimensions.find((d) => d.key === key);
    if (!base) continue;
    const found = menus.dimensions.find((d) => d.key === key);
    const count = found ? leafIds(found.values).size : 0;
    const expected = leafIds(base.values).size;
    if (count < Math.ceil(expected * MIN_SHARE_OF_BUNDLED)) problems.push(`${key}: ${count} of ~${expected} values`);
  }
  if (problems.length) throw new ParseError(url, `implausible filter menus (${problems.join("; ")})`);
}

export function leafIds(nodes: SnapshotNode[], into = new Set<number>()): Set<number> {
  for (const n of nodes) {
    if (n.id !== undefined) into.add(n.id);
    if (n.children) leafIds(n.children, into);
  }
  return into;
}

/** `#screenmenu`: group cards > `span.headingSmall` sections > `a.dropdown` + `div.screenmenu_sub` > links. */
function parseScreenMenu(menu: HTMLElement): SnapshotNode[] {
  const groups: SnapshotNode[] = [];
  for (const card of menu.querySelectorAll(".screenmenu_card")) {
    const header = card.querySelector(".card-header");
    const body = card.querySelector(".screenmenu_card-body");
    if (!header || !body) continue;
    const group: SnapshotNode = { name: text(header), children: [] };
    let section: SnapshotNode | undefined;
    for (const child of body.childNodes) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.classList.contains("headingSmall")) {
        section = { name: text(child), children: [] };
        group.children!.push(section);
      } else if (child.tagName === "DIV") {
        parseScreenLinks(child, (section ?? group).children!);
      }
    }
    groups.push(group);
  }
  return groups;
}

/** Links of one section: plain links are values, `a.dropdown` names the `div.screenmenu_sub` after it. */
function parseScreenLinks(container: HTMLElement, into: SnapshotNode[]): void {
  let dropdown: SnapshotNode | undefined;
  for (const el of container.childNodes) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.tagName === "A" && el.classList.contains("dropdown")) {
      dropdown = { name: text(el), children: [] };
      into.push(dropdown);
    } else if (el.tagName === "A") {
      const leaf = screenLink(el);
      if (leaf) into.push(leaf);
    } else if (el.tagName === "DIV" && el.classList.contains("screenmenu_sub")) {
      const target = dropdown?.children ?? into;
      for (const a of el.querySelectorAll("a")) {
        const leaf = screenLink(a);
        if (leaf) target.push(leaf);
      }
      dropdown = undefined;
    } else if (el.tagName === "DIV") {
      parseScreenLinks(el, into);
    }
  }
}

function screenLink(a: HTMLElement): SnapshotNode | undefined {
  const id = /[?&]scrn=(\d+)/.exec(a.getAttribute("href") ?? "")?.[1];
  const name = text(a);
  if (id === undefined || !name) return undefined;
  const node: SnapshotNode = { id: Number(id), name };
  if (/display\s*:\s*none/i.test(a.getAttribute("style") ?? "")) node.hidden = true;
  return node;
}

/** A navbar submenu: every element whose `onclick` opens a listing filtered by one value. */
function parseNavbarMenu(list: HTMLElement, idPattern: RegExp): SnapshotNode[] {
  const values: SnapshotNode[] = [];
  const ids = new Set<number>();
  for (const el of list.querySelectorAll("[onclick]")) {
    const id = idPattern.exec(el.getAttribute("onclick") ?? "")?.[1]; // skips the "All Transitions" tag=X link
    const name = text(el);
    if (id === undefined || !name || ids.has(Number(id))) continue;
    ids.add(Number(id));
    values.push({ id: Number(id), name });
  }
  return values;
}

function text(el: HTMLElement): string {
  return el.textContent.replace(/\s+/g, " ").trim();
}
