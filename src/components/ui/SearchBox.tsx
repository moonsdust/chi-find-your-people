// A search box with a magnifier, in the same style as the sidebar's track search.
import { focusRing } from "./styles";

export function SearchBox({
  id,
  label,
  placeholder,
  value,
  onChange,
  className = "",
}: {
  id: string;
  /** Read out by screen readers, e.g. "Search your sessions" */
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div role="search" className={`relative ${className}`}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <svg
        className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <path stroke="currentColor" strokeLinecap="round" strokeWidth="2" d="m21 21-4.35-4.35M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z" />
      </svg>
      <input
        id={id}
        type="search"
        autoComplete="off"
        enterKeyHint="search"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`min-h-12 w-full rounded-control border border-ink bg-paper pr-4 pl-12 text-base placeholder:text-ink/50 ${focusRing}`}
      />
    </div>
  );
}
