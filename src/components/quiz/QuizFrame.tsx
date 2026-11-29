// Shared layout for the questionnaires ("Plan my schedule", "Find people like me").
// Phones: its own page. Desktop: right half of the screen. Both close with the ✕ in the header.
// The footer sticks to the bottom of the screen.
import { useState, type ReactNode, type Ref } from "react";
import { Chevron } from "../ui/Chevron";
import { chip, chipOff, chipOn, focusRing, iconBtn } from "../ui/styles";

export interface QuizFrameProps {
  id: string;
  title: string;
  /** 0-based question index; pass `total` (or more) on the results screen to hide the progress bar */
  step: number;
  total: number;
  onClose: () => void;
  footer?: ReactNode;
  /** Message read out after copy / share / save */
  status?: string;
  bodyRef?: Ref<HTMLDivElement>;
  className?: string;
  children: ReactNode;
}

export function QuizFrame({ id, title, step, total, onClose, footer, status = "", bodyRef, className = "", children }: QuizFrameProps) {
  // Which way the last step change went, so the new question slides in from that side.
  // Stays null until the step first changes: when the panel opens, the panel's own entrance runs instead.
  const [shownStep, setShownStep] = useState(step);
  const [direction, setDirection] = useState<"fwd" | "back" | null>(null);
  if (step !== shownStep) {
    setShownStep(step);
    setDirection(step > shownStep ? "fwd" : "back");
  }

  return (
    <aside aria-labelledby={`${id}-title`} className={`flex flex-col bg-paper font-sans text-body md:border-l md:border-ink ${className}`}>
      {/* Kept short because it's sticky on phones. The panel title is smaller than the question heading. */}
      <header className="sticky top-0 z-10 border-b border-ink bg-paper px-5 py-3 md:px-8 md:py-5">
        <div className="flex items-center gap-3 md:gap-4">
          <h2 id={`${id}-title`} className="flex-1 text-base font-semibold tracking-tight md:text-xl">
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label={`Close ${title}`} className={`${iconBtn} grid`}>
            <svg className="size-5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path stroke="currentColor" strokeLinecap="round" strokeWidth="2" d="M6 18 18 6M18 18 6 6" />
            </svg>
          </button>
        </div>
        {step < total && (
          <div className="mt-3">
            <p className="text-xs text-mute">
              Question {step + 1} of {total}
            </p>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/15" aria-hidden="true">
              <div
                className="h-full origin-left bg-accent transition-transform duration-200 ease-in-out"
                style={{ transform: `scaleX(${(step + 1) / total})` }}
              />
            </div>
          </div>
        )}
      </header>

      <div ref={bodyRef} className="flex-1 px-5 py-6 md:overflow-y-auto md:px-8">
        {/* key: each step is a new element, so it animates in (see .quiz-step in index.css) */}
        <div key={step} className={direction ? `quiz-step quiz-step-${direction}` : undefined}>
          {children}
        </div>
      </div>

      {(footer || status) && (
        <footer className="sticky bottom-0 border-t border-ink bg-paper px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] md:px-8">
          {footer}
          <p role="status" className="min-h-5 pt-1 text-center text-sm text-ink empty:min-h-0 empty:pt-0">
            {status}
          </p>
        </footer>
      )}
    </aside>
  );
}

/** One question: heading (focused when the step changes), help text, then the answers. */
export function QuizQuestion({
  title,
  help,
  headingRef,
  children,
}: {
  title: string;
  help: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  return (
    <div>
      <h3 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold leading-tight tracking-tight outline-none">
        {title}
      </h3>
      <p className="mt-2 text-sm text-mute">{help}</p>
      <div className="mt-6">{children}</div>
    </div>
  );
}

/** Multi-select chips, e.g. topics. */
export function ChoiceChips<T extends string | number>({
  label,
  options,
  selected,
  onToggle,
  className = "flex flex-wrap gap-2",
}: {
  /** Pass "contents" to flow inline with sibling buttons */
  className?: string;
  label: string;
  options: { id: T; label: string; count?: number; color?: string }[];
  selected: T[];
  onToggle: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className={className}>
      {options.map((o) => {
        const on = selected.includes(o.id);
        return (
          <button
            key={String(o.id)}
            type="button"
            aria-pressed={on}
            aria-label={o.count !== undefined ? `${o.label}, ${o.count} talks` : undefined}
            onClick={() => onToggle(o.id)}
            className={`${chip} ${on ? chipOn : chipOff}`}
          >
            {o.color && <span className="size-2.5" style={{ backgroundColor: o.color }} aria-hidden="true" />}
            {o.label}
            {o.count !== undefined && (
              <span className="text-xs opacity-60" aria-hidden="true">
                {o.count} {o.count === 1 ? "talk" : "talks"}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** A talk in a results list: colour square, title, type (and optional extra line). */
export function TalkLine({ title, typeName, color, extra }: { title: string; typeName: string; color: string; extra?: ReactNode }) {
  return (
    <li className="flex gap-2 text-sm leading-snug">
      <span className="mt-1.5 size-2 shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
      <span>
        {title} <span className="text-xs text-mute">({typeName})</span>
        {extra && <span className="mt-0.5 block text-xs text-mute">{extra}</span>}
      </span>
    </li>
  );
}

export const toggleIn = <T,>(list: T[], id: T) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/**
 * A talk you can tap to open: shows where it is, who wrote it and the abstract.
 * `where` (room and time) is shown first.
 */
export function TalkDetails({
  talk,
  where,
  action,
}: {
  talk: { title: string; typeName: string; color: string; authors: string[]; abstract?: string };
  where?: ReactNode;
  /** Shown beside the title, e.g. the "Add" button */
  action?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-2">
      <details className="group/talk min-w-0 flex-1">
        <summary className={`-mx-2 flex cursor-pointer list-none [&::-webkit-details-marker]:hidden gap-2 rounded-control px-2 py-1.5 text-sm leading-snug hover:bg-paper-dim ${focusRing}`}>
          <span className="mt-1.5 size-2 shrink-0" style={{ backgroundColor: talk.color }} aria-hidden="true" />
          <span className="flex-1">
            <span className="text-fg">{talk.title}</span> <span className="text-xs text-mute">({talk.typeName})</span>
          </span>
          <Chevron className="mt-0.5 group-open/talk:rotate-180" />
        </summary>
        <div className="mt-1 mb-3 ml-1 space-y-2 border-l-2 border-accent pl-3 text-sm">
          {where && (
            <p className="text-xs">
              <span className="font-semibold">Where: </span>
              {where}
            </p>
          )}
          {talk.authors.length > 0 && (
            <p className="text-xs">
              <span className="font-semibold">Authors: </span>
              {talk.authors.join(", ")}
            </p>
          )}
          {talk.abstract ? (
            <p className="leading-relaxed">{talk.abstract}</p>
          ) : (
            <p className="text-xs text-mute">No abstract available.</p>
          )}
        </div>
      </details>
      {action}
    </li>
  );
}
