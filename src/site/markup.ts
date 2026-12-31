/** Small readers shared by the site's markup parsers. */
import type { HTMLElement } from "node-html-parser";

/** An element's decoded text with whitespace runs collapsed; "" for no element. */
export function cleanText(el: HTMLElement | null | undefined): string {
  return el ? el.text.replace(/\s+/g, " ").trim() : "";
}

/** A numeric query parameter from a link, `onclick` or `data-url` (`…?scrn=71&…` → 71). */
export function numberParam(href: string | null | undefined, name: string): number | undefined {
  const m = new RegExp(`[?&]${name}=(\\d+)`).exec(href ?? "");
  return m ? Number(m[1]) : undefined;
}
