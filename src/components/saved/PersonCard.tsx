// A person in quiz results, a topic's people, or the People list tab in Saved
import { useState } from "react";
import type { Ref } from "react";
import type { PersonMatch } from "../../utils/people";
import type { SavedPerson } from "../../utils/savedPeople";
import { SessionDetails } from "../quiz/QuizFrame";
import { CheckIcon } from "../ui/CheckIcon";
import { SaveButton } from "../ui/SaveButton";
import { btnQuiet, focusRing } from "../ui/styles";

const SESSIONS_SHOWN = 2;
const REASONS_SHOWN = 4;

export function PersonCard({
  person: p,
  saved,
  onToggle,
  reasonsLabel = "In common",
  met,
  onToggleMet,
  className = "",
  ref,
}: {
  person: PersonMatch | SavedPerson;
  saved: boolean;
  onToggle: () => void;
  // e.g. "Also in" for a topic's other topics
  reasonsLabel?: string;
  // Given in the saved People list, to check people off once met
  met?: boolean;
  onToggleMet?: () => void;
  className?: string;
  ref?: Ref<HTMLLIElement>;
}) {
  const [allSessions, setAllSessions] = useState(false);
  const sessions = allSessions ? p.sessions : p.sessions.slice(0, SESSIONS_SHOWN);
  const hidden = p.sessions.length - sessions.length;
  const extraReasons = p.reasons.length - REASONS_SHOWN;

  return (
    <li ref={ref} className={`border-t border-default-medium pt-5 first:border-t-0 first:pt-0 ${className}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold leading-snug">
            {p.name}
          </p>
          {p.affiliation && <p className="mt-0.5 text-xs text-mute">{p.affiliation}</p>}
        </div>
        {onToggleMet && (
          <button
            type="button"
            aria-pressed={met}
            aria-label={`Met ${p.name}`}
            onClick={onToggleMet}
            className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border px-3 text-xs font-medium ${focusRing} ${
              met ? "border-accent bg-accent text-fg hover:bg-accent-dark" : "border-ink bg-paper text-ink hover:bg-paper-dim"
            }`}
          >
            <span className={`grid size-4 place-items-center rounded-full border-2 ${met ? "border-fg bg-fg text-accent" : "border-current"}`}>
              {met && <CheckIcon className="size-3" />}
            </span>
            {met ? "Met" : "Met?"}
          </button>
        )}
        <SaveButton saved={saved} name={p.name} list="my people" onToggle={onToggle} />
      </div>
      {p.reasons.length > 0 && (
        <p className="mt-2 text-sm text-mute">
          <span className="font-semibold text-body">{reasonsLabel}:</span> {p.reasons.slice(0, REASONS_SHOWN).join(", ")}
          {extraReasons > 0 && ` +${extraReasons}`}
        </p>
      )}
      <p className="mt-4 text-xs text-mute">
        {p.sessions.length === 1 ? "1 session. Tap it for details." : `${p.sessions.length} sessions. Tap one for details.`}
      </p>
      <ul className="mt-1 space-y-0.5">
        {sessions.map((t) => (
          <SessionDetails key={t.id} session={t} where={[t.when, t.room, t.timeslot].filter(Boolean).join(", ") || undefined} />
        ))}
      </ul>
      {(hidden > 0 || allSessions) && p.sessions.length > SESSIONS_SHOWN && (
        <button type="button" className={`${btnQuiet} -ml-3 mt-1`} aria-expanded={allSessions} onClick={() => setAllSessions(!allSessions)}>
          {allSessions ? "Show fewer sessions" : `Show ${hidden} more session${hidden === 1 ? "" : "s"}`}
        </button>
      )}
    </li>
  );
}
