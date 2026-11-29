// "Add" / "Added" toggle for putting a talk or session in your schedule.
import { CheckIcon } from "./CheckIcon";
import { focusRing } from "./styles";

export function SaveButton({
  saved,
  onToggle,
  name,
  list = "my schedule",
  className = "",
}: {
  saved: boolean;
  onToggle: () => void;
  /** What's being added, for screen readers, e.g. the talk title */
  name: string;
  /** Which list it goes in, for screen readers ("my schedule", "my people") */
  list?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={`Add to ${list}: ${name}`}
      onClick={onToggle}
      className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border px-3 text-xs font-medium ${focusRing} ${
        saved ? "border-accent bg-accent text-fg hover:bg-accent-dark" : "border-ink bg-paper text-ink hover:bg-paper-dim"
      } ${className}`}
    >
      {saved ? (
        <CheckIcon />
      ) : (
        <svg className="size-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      )}
      {saved ? "Added" : "Add"}
    </button>
  );
}
