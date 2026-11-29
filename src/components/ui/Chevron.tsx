// Down-pointing chevron for dropdowns. It's a fixed-size SVG drawn around its own
// centre, so flipping it (down = closed, up = open) doesn't shift it on the page.
// Pass the open-state class as a literal so Tailwind sees it, e.g.
//   <Chevron className="group-open:rotate-180" />
export function Chevron({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`block size-4 shrink-0 text-ink transition-transform duration-150 ease-out ${className}`}
    >
      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
