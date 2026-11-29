// Colours and fonts live in the CSS (index.css theme + App.css). Canvas and WebGL
// can't use CSS directly, so they read the same custom properties through these helpers.

/** Value of a CSS custom property, e.g. cssVar("--color-ink") -> "#294270". */
export function cssVar(name: string, el: Element = document.documentElement, fallback = ""): string {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  return v || fallback;
}

/** Turn a colour that may be a `var(--x)` reference into a concrete value a canvas can draw with. */
export function resolveColor(value: string, el?: Element): string {
  const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec(value.trim());
  return m ? cssVar(m[1], el, m[2] ?? "#000") : value;
}

/** A CSS colour variable as a number for three.js (0xrrggbb). Accepts #rgb and #rrggbb. */
export function cssHex(name: string, el: Element, fallback: number): number {
  let v = resolveColor(cssVar(name, el), el).replace("#", "");
  if (v.length === 3) v = v.replace(/./g, (c) => c + c);
  const n = parseInt(v, 16);
  return /^[0-9a-f]{6}$/i.test(v) && !Number.isNaN(n) ? n : fallback;
}
