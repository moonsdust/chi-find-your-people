// Colour for a talk type: the programme's own colour, else one of the fallback
// colours defined in index.css (--color-type-1 ... --color-type-8).
const FALLBACKS = 8;

export function getContentTypeColor(typeId: number, color?: string): string {
  return color || `var(--color-type-${(Math.abs(typeId) % FALLBACKS) + 1})`;
}
