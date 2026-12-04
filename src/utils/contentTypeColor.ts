// The programme's colour for a session type, else a fallback from index.css (`--color-type-n`)
const FALLBACKS = 8;

export function getContentTypeColor(typeId: number, color?: string): string {
  return color || `var(--color-type-${(Math.abs(typeId) % FALLBACKS) + 1})`;
}
